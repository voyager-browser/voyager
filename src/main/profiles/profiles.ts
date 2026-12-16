import { randomUUID } from 'node:crypto'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { app, session } from 'electron'
import {
  DEFAULT_PROFILE_ID,
  type CreateProfileInput,
  type ProfileInfo,
  type RenameProfileInput
} from '../../shared/profiles'
import { dropProfileStores, profileDataDir } from '../store'
import { invalidateBookmarksState } from '../bookmarks/bookmarks'
import { clearTopSitesCache } from '../preload/preloadTopSites'
import { clearContentBlockingProfileCache } from '../contentBlocking/contentBlocking'
import { clearHistoryProfileCache } from '../history/history'
import { readJsonFile, writeJsonFile } from '../store/jsonFile'

interface ProfilesRegistry {
  profiles: ProfileInfo[]
  lastProfileId: string
}

const REGISTRY_FILE = 'profiles.json'
const PARTITION_PREFIX = 'persist:voyager-profile-'

let cached: ProfilesRegistry | null = null
const deletingProfiles = new Set<string>()
const deletionEndedListeners = new Set<() => void>()

function registryPath(): string {
  return join(app.getPath('userData'), REGISTRY_FILE)
}

function builtinProfile(): ProfileInfo {
  return { id: DEFAULT_PROFILE_ID, name: 'Default', createdAt: 0, isDefault: true }
}

function normalizePicture(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (!trimmed || !trimmed.startsWith('data:image/')) return undefined
  return trimmed
}

function normalizeProfile(value: unknown): ProfileInfo | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<ProfileInfo> & Record<string, unknown>
  if (typeof candidate.id !== 'string' || candidate.id.trim() === '') return null
  if (typeof candidate.name !== 'string' || candidate.name.trim() === '') return null
  const picture = normalizePicture(candidate.picture)
  return {
    id: candidate.id,
    name: candidate.name.trim(),
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
    ...(picture ? { picture } : {}),
    ...(candidate.id === DEFAULT_PROFILE_ID ? { isDefault: true } : {})
  }
}

function readRegistry(): ProfilesRegistry {
  const raw = readJsonFile<Partial<ProfilesRegistry>>(registryPath(), {})
  const seen = new Set<string>()
  const profiles: ProfileInfo[] = []
  for (const value of Array.isArray(raw.profiles) ? raw.profiles : []) {
    const profile = normalizeProfile(value)
    if (!profile || seen.has(profile.id)) continue
    seen.add(profile.id)
    profiles.push(profile)
  }
  if (!seen.has(DEFAULT_PROFILE_ID)) profiles.unshift(builtinProfile())
  const lastProfileId =
    typeof raw.lastProfileId === 'string' &&
    profiles.some((profile) => profile.id === raw.lastProfileId)
      ? raw.lastProfileId
      : DEFAULT_PROFILE_ID
  return { profiles, lastProfileId }
}

function registry(): ProfilesRegistry {
  if (!cached) cached = readRegistry()
  return cached
}

function persist(): void {
  if (cached) writeJsonFile(registryPath(), cached)
}

/** Every profile, in creation order with the built-in profile first. */
export function listProfiles(): ProfileInfo[] {
  return registry().profiles.map((profile) => ({ ...profile }))
}

export function profileById(id: string): ProfileInfo | undefined {
  const profile = registry().profiles.find((candidate) => candidate.id === id)
  return profile ? { ...profile } : undefined
}

/** Profile new windows should open with when no other profile is specified. */
export function lastProfileId(): string {
  return registry().lastProfileId
}

export function setLastProfileId(id: string): void {
  if (!profileById(id)) return
  registry().lastProfileId = id
  persist()
}

/** True only while a profile is registered and not being torn down. */
export function profileIsAvailable(id: string): boolean {
  return !deletingProfiles.has(id) && profileById(id) !== undefined
}

/** Whether any profile deletion is still in progress. */
export function isProfileDeletionPending(): boolean {
  return deletingProfiles.size > 0
}

/** Mark a profile unavailable before closing its windows and clearing its data. */
export function beginProfileDeletion(id: string): void {
  deletingProfiles.add(id)
}

export function onProfileDeletionEnded(listener: () => void): void {
  deletionEndedListeners.add(listener)
}

export function endProfileDeletion(id: string): void {
  deletingProfiles.delete(id)
  for (const listener of deletionEndedListeners) listener()
}

/**
 * Session partition for a profile. The default profile deliberately uses
 * `null` (Electron's default persistent session) so existing cookies and
 * storage continue to work after upgrading.
 */
export function profilePartition(id: string): string | null {
  return id === DEFAULT_PROFILE_ID ? null : `${PARTITION_PREFIX}${id}`
}

function assertUniqueName(name: string, exceptId?: string): string {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Profile name cannot be empty')
  const clash = registry().profiles.some(
    (profile) => profile.id !== exceptId && profile.name.toLowerCase() === trimmed.toLowerCase()
  )
  if (clash) throw new Error(`A profile named "${trimmed}" already exists`)
  return trimmed
}

/** Create a profile with its own data directory and return it. */
export function createProfile(input: CreateProfileInput): ProfileInfo {
  const name = assertUniqueName(input.name)
  const id = randomUUID()
  const picture = normalizePicture(input.picture)
  const profile: ProfileInfo = {
    id,
    name,
    createdAt: Date.now(),
    ...(picture ? { picture } : {})
  }
  mkdirSync(profileDataDir(id), { recursive: true })
  registry().profiles.push(profile)
  persist()
  return { ...profile }
}

/** Rename a profile or update its picture. The built-in profile can be renamed but not removed. */
export function updateProfile(input: RenameProfileInput): ProfileInfo {
  const profile = registry().profiles.find((candidate) => candidate.id === input.id)
  if (!profile) throw new Error('Profile not found')
  profile.name = assertUniqueName(input.name, input.id)
  if (input.picture !== undefined) {
    const picture = normalizePicture(input.picture)
    if (picture) profile.picture = picture
    else delete profile.picture
  }
  persist()
  return { ...profile }
}

/**
 * Delete a profile, its Electron partition and its data directory. The built-in
 * profile is protected. Callers are responsible for closing windows that use
 * the profile before awaiting this function.
 */
export async function deleteProfile(id: string): Promise<void> {
  if (id === DEFAULT_PROFILE_ID) throw new Error('The default profile cannot be deleted')
  if (!profileById(id)) throw new Error('Profile not found')

  // Named profiles own a persistent partition. Clear its cookies, site data
  // and HTTP cache before removing the on-disk stores. The default profile has
  // no dedicated partition and must never be cleared here.
  const partition = profilePartition(id)
  if (partition) {
    const profileSession = session.fromPartition(partition)
    await profileSession.clearStorageData()
    await profileSession.clearCache()
  }

  // Resolve the entry after the awaits: a concurrent deletion can shift the
  // array while this one clears its partition, so a precomputed index could
  // remove the wrong profile.
  const index = registry().profiles.findIndex((profile) => profile.id === id)
  if (index === -1) throw new Error('Profile not found')
  registry().profiles.splice(index, 1)
  if (registry().lastProfileId === id) registry().lastProfileId = DEFAULT_PROFILE_ID
  persist()
  dropProfileStores(id)
  invalidateBookmarksState(id)
  clearTopSitesCache(id)
  clearContentBlockingProfileCache(id)
  clearHistoryProfileCache(id)
  rmSync(profileDataDir(id), { recursive: true, force: true })
}
