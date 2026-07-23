import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");

function read(relativePath) {
  const absolutePath = resolve(root, relativePath);
  if (!existsSync(absolutePath)) {
    throw new Error(`Missing required iOS file: ${relativePath}`);
  }
  return readFileSync(absolutePath, "utf8");
}

function requireText(file, text, message) {
  if (!file.includes(text)) throw new Error(message);
}

const capacitorConfig = read("capacitor.config.ts");
const infoPlist = read("ios/App/App/Info.plist");
const appDelegate = read("ios/App/App/AppDelegate.swift");
const database = read("app/music/db.ts");
const workflow = read(".github/workflows/ios-build.yml");
const storyboard = read("ios/App/App/Base.lproj/Main.storyboard");
const generatedConfig = read("ios/App/App/capacitor.config.json");
const staticIndex = read("dist-static/index.html");

requireText(capacitorConfig, 'appId: "com.iceking1199.auralis"', "Unexpected iOS bundle identifier");
requireText(capacitorConfig, 'webDir: "dist-static"', "Capacitor must package the static build");
requireText(infoPlist, "<string>audio</string>", "Background audio mode is missing");
requireText(appDelegate, "AuralisNativePlugin", "Native Auralis bridge is missing");
requireText(appDelegate, "MPRemoteCommandCenter", "Lock-screen media controls are missing");
requireText(appDelegate, "UIDocumentPickerViewController", "Native media importer is missing");
requireText(appDelegate, 'CAPPluginMethod(name: "resolveMedia"', "Update-safe media resolver is missing");
requireText(appDelegate, '"uri": relativeReference', "Native media references must remain stable across app updates");
requireText(database, 'const AURALIS_DB_NAME = "auralis-library"', "IndexedDB name must remain stable across app updates");
requireText(database, 'objectStoreNames.contains("users")', "Account store migration guard is missing");
requireText(infoPlist, "<string>arm64</string>", "Device build must target ARM64 iPhones");
requireText(workflow, "auralis.ipa", "Sideloadly IPA packaging is missing");
requireText(storyboard, 'customClass="AuralisViewController"', "Custom bridge controller is not registered");
requireText(generatedConfig, '"appId": "com.iceking1199.auralis"', "Capacitor sync did not use the Auralis config");
requireText(staticIndex, 'id="root"', "Static Auralis entry point was not built");

for (const relativePath of [
  "ios/App/App.xcodeproj/project.pbxproj",
  "ios/App/CapApp-SPM/Package.swift",
  "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png",
  "ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png",
]) {
  if (!existsSync(resolve(root, relativePath))) {
    throw new Error(`Missing required iOS asset: ${relativePath}`);
  }
}

console.log("Auralis iOS project structure is valid.");
