import { defineManifest } from "@crxjs/vite-plugin";

// Stable extension ID. Generated once and pinned here so the OAuth callback
// `https://<EXTENSION_ID>.chromiumapp.org/` doesn't change between rebuilds.
// To regenerate, follow https://developer.chrome.com/docs/extensions/reference/manifest/key
const STABLE_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxwIDAQAB";

export default defineManifest({
  manifest_version: 3,
  name: "Chinese Tutor",
  version: "0.1.0",
  description: "Read Chinese aloud with character-level highlighting + AI tutor sidebar.",
  // Replace STABLE_KEY with the real key after first install (chrome generates one);
  // for now we leave it commented so Chrome auto-assigns. After you note the ID,
  // generate a key with the official tool and paste here to lock the ID.
  // key: STABLE_KEY,
  permissions: [
    "contextMenus",
    "sidePanel",
    "storage",
    "offscreen",
    "scripting",
    "activeTab",
    "identity",
    "commands",
  ],
  host_permissions: ["<all_urls>"],
  action: {
    default_title: "Chinese Tutor",
  },
  background: {
    service_worker: "src/background/index.ts",
    type: "module",
  },
  side_panel: {
    default_path: "sidepanel.html",
  },
  options_ui: {
    page: "options.html",
    open_in_tab: true,
  },
  content_scripts: [
    {
      matches: ["<all_urls>"],
      js: ["src/content/index.ts"],
      run_at: "document_idle",
    },
  ],
  web_accessible_resources: [
    {
      resources: ["offscreen.html", "assets/*"],
      matches: ["<all_urls>"],
    },
  ],
  commands: {
    // Cmd+Shift+R conflicts with Chrome's hard-reload; Cmd+Shift+T with
    // reopen-closed-tab. Picking chords that Chrome / macOS leave free.
    "read-page": {
      suggested_key: { default: "Ctrl+Shift+Y", mac: "Command+Shift+Y" },
      description: "Read this page aloud",
    },
    "read-selection": {
      suggested_key: { default: "Ctrl+Shift+E", mac: "Command+Shift+E" },
      description: "Read the current selection aloud",
    },
    "send-to-tutor": {
      suggested_key: { default: "Ctrl+Shift+K", mac: "Command+Shift+K" },
      description: "Send selection to the Chinese Tutor sidebar",
    },
    "open-sidebar": {
      suggested_key: { default: "Ctrl+Shift+L", mac: "Command+Shift+L" },
      description: "Open the Chinese Tutor sidebar",
    },
    "toggle-play": {
      // Chrome only allows 4 commands with default chords. This one is
      // unbound by default — set it yourself at chrome://extensions/shortcuts
      // if you want a global pause/resume key. In-overlay `Space` still works.
      description: "Pause / resume the current TTS playback",
    },
  },
});

// Re-export so TS doesn't complain about unused import
export { STABLE_KEY };
