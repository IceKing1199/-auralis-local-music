import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.iceking1199.auralis",
  appName: "Auralis",
  webDir: "dist-static",
  backgroundColor: "#090d12",
  server: {
    iosScheme: "capacitor",
  },
  ios: {
    backgroundColor: "#090d12",
    contentInset: "automatic",
    preferredContentMode: "mobile",
    scrollEnabled: true,
  },
};

export default config;
