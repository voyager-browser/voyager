/** Declarative description of the cross-platform Chrome APIs Voyager emulates. */
export interface ExtensionApiMethodDefinition {
  /** Value returned to callbacks/promises when the bridge is unavailable. */
  fallback?: unknown
  /** Return the fallback directly because callers expect a synchronous value. */
  synchronous?: boolean
  /** Replace a native method even when the namespace is otherwise preserved. */
  force?: boolean
}

export interface ExtensionApiNode {
  methods?: Record<string, ExtensionApiMethodDefinition>
  events?: string[]
  /** Events whose listener registration must also reach the main process. */
  bridgedEvents?: string[]
  /** Declarative events that also expose rule-management methods. */
  ruleEvents?: string[]
  /** Constructor-style members used to build declarative rules. */
  constructors?: string[]
  constants?: Record<string, unknown>
  properties?: Record<string, ExtensionApiNode>
  /** Add only missing members so Electron's native bindings keep working. */
  preserveNative?: boolean
}

const contentSettingNode = (
  extra: Record<string, ExtensionApiMethodDefinition> = {}
): ExtensionApiNode => ({
  methods: {
    get: { fallback: {} },
    set: {},
    clear: {},
    getAll: { fallback: [] },
    ...extra
  },
  events: ['onSettingChanged']
})

const SCRIPT_CODES = [
  'Afak',
  'Arab',
  'Aran',
  'Armi',
  'Armn',
  'Avst',
  'Bali',
  'Bamu',
  'Bass',
  'Batk',
  'Beng',
  'Blis',
  'Bopo',
  'Brah',
  'Brai',
  'Bugi',
  'Buhd',
  'Cakm',
  'Cans',
  'Cari',
  'Cham',
  'Cher',
  'Cirt',
  'Copt',
  'Cprt',
  'Cyrl',
  'Cyrs',
  'Deva',
  'Dsrt',
  'Dupl',
  'Egyd',
  'Egyh',
  'Egyp',
  'Elba',
  'Ethi',
  'Geor',
  'Geok',
  'Glag',
  'Goth',
  'Gran',
  'Grek',
  'Gujr',
  'Guru',
  'Hang',
  'Hani',
  'Hano',
  'Hans',
  'Hant',
  'Hebr',
  'Hluw',
  'Hmng',
  'Hung',
  'Inds',
  'Ital',
  'Java',
  'Jpan',
  'Jurc',
  'Kali',
  'Khar',
  'Khmr',
  'Khoj',
  'Knda',
  'Kpel',
  'Kthi',
  'Lana',
  'Laoo',
  'Latf',
  'Latg',
  'Latn',
  'Lepc',
  'Limb',
  'Lina',
  'Linb',
  'Lisu',
  'Loma',
  'Lyci',
  'Lydi',
  'Mand',
  'Mani',
  'Maya',
  'Mend',
  'Merc',
  'Mero',
  'Mlym',
  'Moon',
  'Mong',
  'Mroo',
  'Mtei',
  'Mymr',
  'Narb',
  'Nbat',
  'Nkgb',
  'Nkoo',
  'Nshu',
  'Ogam',
  'Olck',
  'Orkh',
  'Orya',
  'Osma',
  'Palm',
  'Perm',
  'Phag',
  'Phli',
  'Phlp',
  'Phlv',
  'Phnx',
  'Plrd',
  'Prti',
  'Rjng',
  'Roro',
  'Runr',
  'Samr',
  'Sara',
  'Sarb',
  'Saur',
  'Sgnw',
  'Shaw',
  'Shrd',
  'Sind',
  'Sinh',
  'Sora',
  'Sund',
  'Sylo',
  'Syrc',
  'Syre',
  'Syrj',
  'Syrn',
  'Tagb',
  'Takr',
  'Tale',
  'Talu',
  'Taml',
  'Tang',
  'Tavt',
  'Telu',
  'Teng',
  'Tfng',
  'Tglg',
  'Thaa',
  'Thai',
  'Tibt',
  'Tirh',
  'Ugar',
  'Vaii',
  'Visp',
  'Wara',
  'Wole',
  'Xpeo',
  'Xsux',
  'Yiii',
  'Zmth',
  'Zsym',
  'Zyyy'
] as const

export const EXTENSION_API_SCHEMA: Record<string, ExtensionApiNode> = {
  accessibilityFeatures: {
    properties: {
      animationPolicy: {
        methods: {
          get: {},
          set: {},
          clear: {}
        },
        events: ['onChange']
      }
    }
  },
  alarms: {
    methods: {
      create: {},
      get: {},
      getAll: {},
      clear: {},
      clearAll: {}
    },
    events: ['onAlarm']
  },
  bookmarks: {
    methods: {
      getTree: {},
      get: {},
      getChildren: {},
      getRecent: {},
      search: {},
      create: {},
      update: {},
      move: {},
      remove: {},
      removeTree: {}
    },
    events: ['onCreated', 'onUpdated', 'onRemoved', 'onMoved']
  },
  browsingData: {
    methods: {
      removeData: {},
      removeDataType: {}
    }
  },
  cookies: {
    methods: {
      get: {},
      getAll: {},
      set: {},
      remove: {}
    },
    events: ['onChanged']
  },
  extension: {
    methods: {
      getBackgroundPage: { fallback: null },
      getExtensionTabs: { fallback: [] },
      getURL: { fallback: '' },
      getManifest: { fallback: {} },
      getId: { fallback: '' },
      getExtension: { fallback: null },
      getViews: { fallback: [] },
      sendMessage: { fallback: false },
      sendRequest: { fallback: false },
      setUpdateUrlData: {},
      isAllowedIncognitoAccess: { fallback: false },
      isAllowedFileSchemeAccess: { fallback: false }
    },
    events: ['onInstalled', 'onRequest', 'onRequestExternal', 'onUpdateAvailable', 'onSuspend'],
    constants: {
      inIncognitoContext: false,
      ViewType: { tab: 'tab', popup: 'popup' }
    }
  },
  browserAction: {
    preserveNative: true,
    methods: {
      disable: {},
      enable: {},
      getBadgeBackgroundColor: { fallback: {} },
      getBadgeText: { fallback: '' },
      getPopup: { fallback: '' },
      getTitle: { fallback: '' },
      setBadgeBackgroundColor: {},
      setBadgeText: {},
      setIcon: {},
      setPopup: {},
      setTitle: {}
    },
    events: ['onClicked']
  },
  pageAction: {
    preserveNative: true,
    methods: {
      getPopup: { fallback: '' },
      getTitle: { fallback: '' },
      hide: {},
      setIcon: {},
      setPopup: {},
      setTitle: {},
      show: {}
    },
    events: ['onClicked']
  },
  debugger: {
    methods: {
      attach: {},
      detach: {},
      getTargets: { fallback: [] },
      sendCommand: { fallback: {} }
    },
    events: ['onDetach', 'onEvent'],
    constants: {
      DetachReason: { target_closed: 'target_closed', canceled_by_user: 'canceled_by_user' },
      TargetInfoType: {
        page: 'page',
        background_page: 'background_page',
        worker: 'worker',
        other: 'other'
      }
    }
  },
  declarativeContent: {
    ruleEvents: ['onPageChanged'],
    constructors: [
      'PageStateMatcher',
      'RequestContentScript',
      'SetIcon',
      'ShowAction',
      'ShowPageAction'
    ]
  },
  declarativeWebRequest: {
    ruleEvents: ['onMessage', 'onRequest'],
    constructors: [
      'AddRequestCookie',
      'AddResponseCookie',
      'AddResponseHeader',
      'CancelRequest',
      'EditRequestCookie',
      'EditResponseCookie',
      'IgnoreRules',
      'RedirectByRegEx',
      'RedirectRequest',
      'RedirectToEmptyDocument',
      'RedirectToTransparentImage',
      'RemoveRequestCookie',
      'RemoveRequestHeader',
      'RemoveResponseCookie',
      'RemoveResponseHeader',
      'RequestMatcher',
      'SendMessageToExtension',
      'SetRequestHeader'
    ],
    constants: {
      Stage: {
        onBeforeRequest: 'onBeforeRequest',
        onBeforeSendHeaders: 'onBeforeSendHeaders',
        onHeadersReceived: 'onHeadersReceived',
        onAuthRequired: 'onAuthRequired'
      }
    }
  },
  desktopCapture: {
    methods: {
      cancelChooseDesktopMedia: {},
      chooseDesktopMedia: { fallback: '' }
    },
    constants: {
      DesktopCaptureSourceType: { screen: 'screen', window: 'window', tab: 'tab', audio: 'audio' },
      SelfCapturePreferenceEnum: { include: 'include', exclude: 'exclude' },
      SystemAudioPreferenceEnum: { include: 'include', exclude: 'exclude' },
      WindowAudioPreferenceEnum: { system: 'system', window: 'window', exclude: 'exclude' }
    }
  },
  dom: {
    preserveNative: true,
    methods: {
      openOrClosedShadowRoot: { fallback: null }
    }
  },
  pageCapture: {
    methods: {
      saveAsMHTML: { fallback: '' }
    }
  },
  tabCapture: {
    methods: {
      capture: { fallback: null },
      getCapturedTabs: { fallback: [] },
      getMediaStreamId: { fallback: '' }
    },
    events: ['onStatusChanged'],
    constants: {
      TabCaptureState: {
        pending: 'pending',
        active: 'active',
        stopped: 'stopped',
        error: 'error'
      }
    }
  },
  devtools: {
    properties: {
      inspectedWindow: {
        methods: {
          eval: { fallback: null },
          getResources: { fallback: [] },
          reload: {}
        },
        events: ['onResourceAdded', 'onResourceContentCommitted']
      },
      network: {
        methods: {
          getHAR: { fallback: '' }
        },
        events: ['onNavigated', 'onRequestFinished']
      },
      panels: {
        methods: {
          create: { fallback: null },
          openResource: {},
          setOpenResourceHandler: {},
          setThemeChangeHandler: {}
        },
        constants: {
          Theme: { default: 'default', dark: 'dark' },
          themeName: 'default'
        },
        properties: {
          elements: {
            methods: { createSidebarPane: { fallback: null } },
            events: ['onSelectionChanged']
          },
          sources: {
            methods: { createSidebarPane: { fallback: null } },
            events: ['onSelectionChanged']
          }
        }
      },
      performance: {
        events: ['onProfilingStarted', 'onProfilingStopped']
      },
      recorder: {
        methods: {
          createView: { fallback: null },
          registerRecorderExtensionPlugin: {}
        }
      }
    }
  },
  fontSettings: {
    methods: {
      clearDefaultFixedFontSize: {},
      clearDefaultFontSize: {},
      clearFont: {},
      clearMinimumFontSize: {},
      getDefaultFixedFontSize: { fallback: {} },
      getDefaultFontSize: { fallback: {} },
      getFont: { fallback: {} },
      getFontList: { fallback: [] },
      getMinimumFontSize: { fallback: {} },
      setDefaultFixedFontSize: {},
      setDefaultFontSize: {},
      setFont: {},
      setMinimumFontSize: {}
    },
    events: [
      'onDefaultFixedFontSizeChanged',
      'onDefaultFontSizeChanged',
      'onFontChanged',
      'onMinimumFontSizeChanged'
    ],
    constants: {
      GenericFamily: {
        standard: 'standard',
        sansserif: 'sansserif',
        serif: 'serif',
        fixed: 'fixed',
        cursive: 'cursive',
        fantasy: 'fantasy',
        math: 'math'
      },
      LevelOfControl: {
        not_controllable: 'not_controllable',
        controlled_by_other_extensions: 'controlled_by_other_extensions',
        controllable_by_this_extension: 'controllable_by_this_extension',
        controlled_by_this_extension: 'controlled_by_this_extension'
      },
      ScriptCode: Object.fromEntries(SCRIPT_CODES.map((code) => [code, code]))
    }
  },
  gcm: {
    methods: {
      register: { fallback: '' },
      send: { fallback: '' },
      unregister: {}
    },
    events: ['onMessage', 'onMessagesDeleted', 'onSendError']
  },
  identity: {
    preserveNative: true,
    methods: {
      clearAllCachedAuthTokens: {},
      getAuthToken: { fallback: '' },
      getProfileUserInfo: { fallback: {} },
      getRedirectURL: { fallback: '' },
      launchWebAuthFlow: { fallback: '' },
      removeCachedAuthToken: {}
    },
    events: ['onSignInChanged'],
    constants: { AccountStatus: { SYNC: 'SYNC', ANY: 'ANY' } }
  },
  instanceID: {
    methods: {
      deleteID: {},
      deleteToken: {},
      getCreationTime: { fallback: 0 },
      getID: { fallback: '' },
      getToken: { fallback: '' }
    },
    events: ['onTokenRefresh']
  },
  mimeHandler: {
    methods: {
      abortAndFallbackToNativeHandler: {},
      getMimeHandlerOptions: { fallback: {} },
      getStreamInfo: { fallback: {} },
      setMimeHandlerOptions: {}
    }
  },
  omnibox: {
    methods: {
      sendSuggestions: {},
      setDefaultSuggestion: {}
    },
    events: [
      'onActionExecuted',
      'onDeleteSuggestion',
      'onInputCancelled',
      'onInputChanged',
      'onInputEntered',
      'onInputStarted'
    ],
    constants: {
      DescriptionStyleType: { url: 'url', match: 'match', dim: 'dim' },
      OnInputEnteredDisposition: {
        currentTab: 'currentTab',
        newForegroundTab: 'newForegroundTab',
        newBackgroundTab: 'newBackgroundTab'
      }
    }
  },
  power: {
    methods: {
      releaseKeepAwake: {},
      requestKeepAwake: {}
    },
    constants: { Level: { system: 'system', display: 'display' } }
  },
  printerProvider: {
    events: [
      'onGetCapabilityRequested',
      'onGetPrintersRequested',
      'onGetUsbPrinterInfoRequested',
      'onPrintRequested'
    ],
    constants: {
      PrintError: {
        OK: 'OK',
        FAILED: 'FAILED',
        INVALID_TICKET: 'INVALID_TICKET',
        INVALID_DATA: 'INVALID_DATA'
      }
    }
  },
  publicSuffix: {
    methods: {
      getDomain: { fallback: '' },
      getKnownSuffix: { fallback: '' },
      isKnownSuffix: { fallback: false }
    },
    constants: { DomainEncoding: { punycode: 'punycode', display: 'display' } }
  },
  runtime: {
    // Electron owns messaging and ports; only replace APIs whose native
    // implementation cannot safely enumerate Voyager's extension views.
    preserveNative: true,
    methods: {
      getContexts: { fallback: [], force: true }
    },
    events: ['onInstalled', 'onStartup', 'onSuspend', 'onSuspendCanceled']
  },
  ttsEngine: {
    methods: {
      sendTtsAudio: {},
      sendTtsEvent: {},
      updateLanguage: {},
      updateVoices: {}
    },
    events: [
      'onInstallLanguageRequest',
      'onLanguageStatusRequest',
      'onPause',
      'onResume',
      'onSpeak',
      'onSpeakWithAudioStream',
      'onStop',
      'onUninstallLanguageRequest'
    ],
    constants: {
      LanguageInstallStatus: {
        notInstalled: 'notInstalled',
        installing: 'installing',
        installed: 'installed',
        failed: 'failed'
      },
      TtsClientSource: { chromefeature: 'chromefeature', extension: 'extension' },
      VoiceGender: { male: 'male', female: 'female' }
    }
  },
  declarativeNetRequest: {
    methods: {
      updateDynamicRules: {},
      getDynamicRules: { fallback: [] },
      updateSessionRules: {},
      getSessionRules: { fallback: [] },
      getEnabledRulesets: { fallback: [] },
      getAvailableStaticRulesets: { fallback: [] },
      updateStaticRules: {},
      getMatchedRules: { fallback: { matchedRules: [] } },
      isRegexSupported: { fallback: { isSupported: false } },
      getRuleConfiguration: { fallback: {} }
    },
    events: ['onRuleMatchedDebug']
  },
  contentSettings: {
    events: ['onSettingChanged'],
    properties: {
      cookies: contentSettingNode(),
      images: contentSettingNode(),
      javascript: contentSettingNode(),
      plugins: contentSettingNode({ getResourceIdentifiers: { fallback: [] } }),
      popups: contentSettingNode(),
      notifications: contentSettingNode(),
      geolocation: contentSettingNode(),
      microphone: contentSettingNode(),
      camera: contentSettingNode()
    }
  },
  history: {
    methods: {
      search: { fallback: [] },
      getVisits: { fallback: [] },
      addUrl: {},
      deleteUrl: {},
      deleteVisits: {},
      deleteAll: {},
      deleteRange: {}
    },
    events: ['onVisited', 'onVisitRemoved']
  },
  management: {
    methods: {
      getSelf: { fallback: null },
      getAll: { fallback: [] },
      get: { fallback: null },
      getPermissionWarningsById: { fallback: [] },
      getPermissionWarningsByManifest: { fallback: [] },
      setEnabled: {},
      uninstallSelf: {},
      launchUrl: {}
    },
    events: ['onInstalled', 'onUninstalled', 'onEnabled', 'onDisabled']
  },
  i18n: {
    // Electron usually provides these bindings. When it does not, extension
    // bootstrap code still expects Chrome's synchronous return values.
    preserveNative: true,
    methods: {
      getMessage: { fallback: '', synchronous: true },
      getLanguage: { fallback: 'en', synchronous: true },
      getUILanguage: { fallback: 'en-US', synchronous: true },
      getAcceptLanguages: { fallback: ['en'], synchronous: true }
    }
  },
  commands: {
    methods: {
      getAll: { fallback: [] }
    },
    events: ['onCommand']
  },
  contextMenus: {
    methods: {
      create: {},
      update: {},
      remove: {},
      removeAll: {},
      getAll: { fallback: [] }
    },
    events: ['onClicked', 'onRemoved']
  },
  downloads: {
    methods: {
      download: {},
      search: { fallback: [] },
      getFileIcon: { fallback: '' },
      open: { fallback: false },
      show: { fallback: false },
      pause: { fallback: false },
      resume: { fallback: false },
      canPause: { fallback: false },
      canResume: { fallback: false },
      cancel: { fallback: false },
      removeFile: {},
      erase: {}
    },
    events: ['onCreated', 'onChanged', 'onErased']
  },
  notifications: {
    methods: {
      create: { fallback: '' },
      update: { fallback: false },
      clear: { fallback: false },
      getAll: { fallback: [] },
      getPermissionLevel: { fallback: 'denied' }
    },
    events: ['onClicked', 'onClosed', 'onButtonClicked', 'onPermissionLevelChanged']
  },
  tts: {
    methods: {
      speak: { fallback: false },
      stop: {},
      pause: {},
      resume: {},
      isSpeaking: { fallback: false },
      getVoices: { fallback: [] }
    },
    events: ['onStart', 'onEnd', 'onWordBoundary', 'onError']
  },
  tabGroups: {
    constants: { TAB_GROUP_ID_NONE: -1 },
    methods: {
      get: { fallback: null },
      getAll: { fallback: [] },
      query: { fallback: [] },
      update: { fallback: null },
      move: { fallback: null }
    },
    events: ['onCreated', 'onUpdated', 'onMoved', 'onRemoved']
  },
  topSites: {
    methods: {
      get: { fallback: [] }
    }
  },
  permissions: {
    // Electron owns permission prompts; keep its methods and add only the
    // lifecycle events its MV3 bindings can omit.
    preserveNative: true,
    methods: {
      request: {},
      contains: { fallback: false },
      getAll: { fallback: { permissions: [], origins: [] } },
      remove: {}
    },
    events: ['onAdded', 'onRemoved', 'onChanged']
  },
  offscreen: {
    // An offscreen document cannot run in this build, but callers still need
    // the enum and callable methods so worker bootstrap does not throw.
    preserveNative: true,
    constants: {
      Reason: {
        AUDIO_CAPTURE: 'AUDIO_CAPTURE',
        CLIPBOARD: 'CLIPBOARD',
        LOCAL_STORAGE: 'LOCAL_STORAGE',
        VIDEO_CAPTURE: 'VIDEO_CAPTURE'
      }
    },
    methods: {
      createDocument: {},
      closeDocument: {},
      hasDocument: { fallback: false }
    }
  },
  sidePanel: {
    preserveNative: true,
    methods: {
      open: { force: true },
      setOptions: { force: true },
      getOptions: { fallback: {}, force: true },
      setPanelBehavior: { force: true },
      getPanelBehavior: {
        fallback: { openPanelOnActionClick: false },
        force: true
      }
    },
    events: ['onPanelOptionsChanged']
  },
  scripting: {
    preserveNative: true,
    constants: {
      ExecutionWorld: { ISOLATED: 'ISOLATED', MAIN: 'MAIN' }
    },
    methods: {
      executeScript: { fallback: [] },
      insertCSS: {},
      removeCSS: {},
      registerContentScripts: {},
      unregisterContentScripts: {},
      getRegisteredContentScripts: { fallback: [] },
      updateContentScripts: {}
    }
  },
  proxy: {
    methods: {
      set: {},
      clear: {},
      get: { fallback: { value: { mode: 'direct' }, levelOfControl: 'not_controllable' } }
    },
    events: ['onProxyError']
  },
  search: {
    methods: {
      query: {}
    }
  },
  sessions: {
    methods: {
      getRecentlyClosed: { fallback: [] },
      getSessions: { fallback: [] },
      restore: { fallback: {} }
    }
  },
  windows: {
    constants: { WINDOW_ID_NONE: -1, WINDOW_ID_CURRENT: -2 },
    methods: {
      get: { fallback: null },
      getAll: { fallback: [] },
      getCurrent: { fallback: null },
      getLastFocused: { fallback: null },
      create: { fallback: null },
      update: { fallback: null },
      remove: {}
    },
    events: ['onCreated', 'onRemoved', 'onFocusChanged']
  },
  webRequest: {
    methods: {
      handlerBehaviorChanged: {},
      handlerResult: {}
    },
    bridgedEvents: [
      'onBeforeRequest',
      'onBeforeSendHeaders',
      'onSendHeaders',
      'onHeadersReceived',
      'onCompleted',
      'onErrorOccurred'
    ],
    // Electron cannot surface redirects or auth challenges, but extensions
    // still register listeners for them during service-worker bootstrap.
    events: ['onBeforeRedirect', 'onAuthRequired']
  },
  idle: {
    methods: {
      setDetectionInterval: {},
      getState: { fallback: 'active' },
      queryState: { fallback: 'active' }
    },
    events: ['onStateChanged']
  },
  system: {
    properties: {
      cpu: {
        methods: {
          getInfo: { fallback: { processors: 0, model: '', speed: 0 } }
        },
        events: ['onUpdated']
      },
      display: {
        methods: {
          getInfo: { fallback: [] },
          getMetrics: { fallback: {} },
          setBrightness: { fallback: false },
          clearBrightness: {},
          enableUnifiedDesktop: { fallback: false }
        },
        events: ['onDisplayChanged']
      },
      memory: {
        methods: {
          getInfo: { fallback: { capacity: 0, availableCapacity: 0 } }
        }
      },
      storage: {
        methods: {
          ejectDevice: { fallback: 'failure' },
          getAvailableCapacity: { fallback: { capacity: 0, availableCapacity: 0 } },
          getInfo: { fallback: {} }
        },
        events: ['onAttached', 'onDetached'],
        constants: {
          EjectDeviceResultCode: {
            success: 'success',
            in_use: 'in_use',
            no_such_device: 'no_such_device',
            failure: 'failure'
          },
          StorageUnitType: { fixed: 'fixed', removable: 'removable', unknown: 'unknown' }
        }
      }
    }
  },
  storage: {
    events: ['onChanged'],
    properties: {
      local: {
        events: ['onChanged'],
        methods: {
          get: { fallback: {} },
          getBytesInUse: { fallback: 0 },
          set: {},
          remove: {},
          clear: {}
        }
      },
      sync: {
        events: ['onChanged'],
        methods: {
          get: { fallback: {} },
          getBytesInUse: { fallback: 0 },
          set: {},
          remove: {},
          clear: {}
        }
      },
      session: {
        events: ['onChanged'],
        methods: {
          get: { fallback: {} },
          getBytesInUse: { fallback: 0 },
          set: {},
          remove: {},
          clear: {}
        }
      },
      managed: {
        events: ['onChanged'],
        methods: {
          get: { fallback: {} },
          getBytesInUse: { fallback: 0 }
        }
      }
    }
  }
}

/** Renderer-to-main request for one emulated extension API call. */
export interface ExtensionApiCallRequest {
  path: string[]
  method: string
  args: unknown[]
}

/** Main-to-renderer notification for one emulated extension API event. */
export interface ExtensionApiEventPayload {
  path: string[]
  event: string
  args: unknown[]
  /** Deliver only to the owning extension when an event is extension-specific. */
  extensionId?: string
}
