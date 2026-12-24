declare module "react-native" {
  export const Platform: {
    OS: "ios" | "android" | "web" | "macos" | "windows" | string;
    Version: number | string;
  };
}
