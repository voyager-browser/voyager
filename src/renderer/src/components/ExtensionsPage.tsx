import { ExtensionsSettings } from './ExtensionsSettings'

export function ExtensionsPage(): React.JSX.Element {
  return (
    <main className="min-h-screen bg-bg px-6 py-8 text-fg">
      <div className="mx-auto max-w-4xl">
        <h1 className="mb-2 text-2xl font-semibold">Extensions</h1>
        <p className="mb-6 text-[13px] text-muted">
          Manage extensions for this profile. Changes apply to the active profile.
        </p>
        <ExtensionsSettings />
      </div>
    </main>
  )
}
