/// <reference types="@vicinae/api">

/*
 * This file is auto-generated from the extension's manifest.
 * Do not modify manually. Instead, update the `package.json` file.
 */

type ExtensionPreferences = {
  /** Bitwarden CLI path - Path to the bw executable. Leave empty to detect it automatically. */
	"bwPath"?: string;
}

declare type Preferences = ExtensionPreferences

declare namespace Preferences {
  /** Command: Vault Dive */
	export type SearchVault = Omit<ExtensionPreferences, never> & {
		
	}
}

declare namespace ToolPreferences {
  
}

declare namespace Arguments {
  /** Command: Vault Dive */
	export type SearchVault = {
		
	}
}