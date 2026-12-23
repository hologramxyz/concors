import type { ExpoConfig } from "expo/config";
import { version } from "./package.json";

const variant = process.env.APP_VARIANT ?? "development";
if (!["development", "preview", "production"].includes(variant))
  throw new Error("APP_VARIANT must be development, preview or production.");
const production = variant === "production";
const personalTeam = process.env.CONCORS_IOS_PERSONAL_TEAM === "true";
if (
  personalTeam &&
  (variant !== "development" || process.env.EAS_BUILD_PROFILE || process.env.EAS_BUILD)
)
  throw new Error(
    "Personal Team builds are local development only; do not use EAS or a store profile.",
  );
const localIdentifier = process.env.CONCORS_IOS_BUNDLE_IDENTIFIER ?? "dev.concors.mobile.local";
if (
  personalTeam &&
  (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(localIdentifier) ||
    [
      "xyz.hologram.concors",
      "xyz.hologram.concors.preview",
      "dev.concors.mobile",
      "dev.concors.mobile.preview",
    ].includes(localIdentifier))
)
  throw new Error(
    "Use a unique reverse-domain CONCORS_IOS_BUNDLE_IDENTIFIER, separate from store/preview IDs.",
  );
const localTeam = personalTeam ? process.env.CONCORS_IOS_TEAM_ID : undefined;
if (localTeam && !/^[A-Z0-9]{10}$/.test(localTeam))
  throw new Error("CONCORS_IOS_TEAM_ID must be the 10-character signing team ID shown by Xcode.");
// Static web previews may share standard HTTPS with other apps under a dedicated path.
// Do not change production/native release routing or accept an external asset origin here.
const webBasePath = process.env.CONCORS_MOBILE_WEB_BASE_PATH;
if (webBasePath && (production || !/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(webBasePath)))
  throw new Error(
    "CONCORS_MOBILE_WEB_BASE_PATH requires a preview build and an absolute URL path.",
  );
const identifier = "xyz.hologram.concors";
// Public project identifiers, not credentials. Explicit empty values keep local-only builds unlinked.
const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID ?? "b928233e-14cd-4e58-95e5-b19d8101bcb6";
const owner = process.env.EXPO_OWNER ?? "guitong35";

const config: ExpoConfig = {
  name: personalTeam ? "Concors Dev" : production ? "Concors" : "Concors Preview",
  slug: "concors",
  version,
  scheme: personalTeam ? "concors-local" : production ? "concors" : "concors-preview",
  platforms: ["ios", "android", "web"],
  orientation: "default",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: personalTeam
      ? localIdentifier
      : production
        ? identifier
        : `${identifier}.preview`,
    ...(localTeam ? { appleTeamId: localTeam } : {}),
    supportsTablet: true,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
    },
    privacyManifests: {
      NSPrivacyTracking: false,
      // Account records, retained workspace content and security/support records leave the phone.
      // Keep these aligned with release/privacy-disclosures.md and App Store Connect's labels.
      NSPrivacyCollectedDataTypes: [
        "Name",
        "EmailAddress",
        "UserID",
        "DeviceID",
        "ProductInteraction",
        "OtherUserContent",
        "PhotosorVideos",
        "CustomerSupport",
        "OtherDiagnosticData",
      ].map((type) => ({
        NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${type}`,
        NSPrivacyCollectedDataTypeLinked: true,
        NSPrivacyCollectedDataTypeTracking: false,
        // Privy's browser sign-in uses a stable browser ID and authenticated analytics events.
        NSPrivacyCollectedDataTypePurposes: [
          "NSPrivacyCollectedDataTypePurposeAppFunctionality",
          ...(["UserID", "DeviceID", "ProductInteraction", "OtherDiagnosticData"].includes(type)
            ? ["NSPrivacyCollectedDataTypePurposeAnalytics"]
            : []),
        ],
      })),
    },
    // Add Universal Links only once the website serves and tests the association file.
  },
  android: {
    softwareKeyboardLayoutMode: "resize",
    package: production ? identifier : `${identifier}.preview`,
    allowBackup: false,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#f4f3ef",
      monochromeImage: "./assets/notification-icon.png",
    },
    blockedPermissions: [
      "android.permission.CAMERA",
      "android.permission.RECORD_AUDIO",
      "android.permission.READ_MEDIA_IMAGES",
      "android.permission.READ_MEDIA_VIDEO",
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      ...(production ? ["android.permission.SYSTEM_ALERT_WINDOW"] : []),
    ],
    ...(process.env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
      : {}),
  },
  web: { bundler: "metro", output: "single", favicon: "./assets/icon.png" },
  ...(webBasePath ? { experiments: { baseUrl: webBasePath } } : {}),
  plugins: [
    "expo-router",
    // The iOS 27 SDK launches only apps on the scene life cycle, and only an app built with it
    // fills an unfolded iPhone Duo: one built with an earlier SDK is shown there at phone size.
    ["expo-build-properties", { ios: { enableSceneSupport: true } }],
    ["expo-secure-store", { faceIDPermission: false }],
    "expo-font",
    ["expo-dev-client", { addGeneratedScheme: variant === "development" }],
    [
      "expo-image-picker",
      {
        photosPermission: "Concors attaches the photos and videos you choose to your messages.",
        cameraPermission: false,
        // This plugin owns the purpose string: `false` would delete one set under `infoPlist`.
        microphonePermission:
          "Concors uses the microphone only while you dictate a message to an agent. Your machine transcribes it, and no recording is kept.",
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/splash.png",
        imageWidth: 160,
        backgroundColor: "#eaebed",
        dark: { image: "./assets/splash-dark.png", backgroundColor: "#1a1a1a" },
      },
    ],
    ...(personalTeam
      ? ["./plugins/with-personal-team.cjs"]
      : ([
          [
            "expo-notifications",
            {
              icon: "./assets/notification-icon.png",
              color: "#202020",
              defaultChannel: "agent-attention",
            },
          ],
        ] satisfies NonNullable<ExpoConfig["plugins"]>)),
  ],
  ...(owner ? { owner } : {}),
  extra: { variant, personalTeam, ...(projectId ? { eas: { projectId } } : {}) },
};

export default config;
