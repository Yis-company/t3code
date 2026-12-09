import * as Schema from "effect/Schema";
import { useLocalStorage } from "./useLocalStorage";

export function useAppRailEnabled() {
  return useLocalStorage("t3code.appRailEnabled", false, Schema.Boolean);
}
