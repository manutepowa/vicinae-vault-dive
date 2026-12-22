import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@vicinae/api", () => import("./vicinae-mock"));

import { defaultServices } from "../src/services";
import { createFakeBw, type FakeBw } from "./fake-bw";
import * as api from "./vicinae-mock";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("defaultServices", () => {
  it("passes the concealed flag to the clipboard", async () => {
    await defaultServices.copy("value", { concealed: true });
    await defaultServices.copy("plain");
    expect(api.Clipboard.copy.mock.calls).toEqual([
      ["value", { concealed: true }],
      ["plain", undefined],
    ]);
  });

  it("opens a URL and closes the window, and forwards the HUD and preferences", async () => {
    await defaultServices.openUrl("https://example.com/");
    expect(api.open).toHaveBeenCalledWith("https://example.com/");
    expect(api.closeMainWindow).toHaveBeenCalled();
    await defaultServices.showHud("Done");
    expect(api.showHUD).toHaveBeenCalledWith("Done");
    await defaultServices.openPreferences();
    expect(api.openExtensionPreferences).toHaveBeenCalled();
  });

  it("asks with a destructive alert and returns the answer", async () => {
    api.confirmAlert.mockResolvedValueOnce(false);
    expect(await defaultServices.confirm({ title: "Trash?", message: "Restorable.", confirmTitle: "Move to Trash" })).toBe(false);
    expect(api.confirmAlert).toHaveBeenCalledWith({
      title: "Trash?",
      message: "Restorable.",
      primaryAction: { title: "Move to Trash", style: "destructive" },
    });
  });

  it("updates the shown toast, setting the message before the fields that redraw it", async () => {
    const update = await defaultServices.toast("animated", "Working");
    const shown = await api.showToast.mock.results[0].value;
    expect(shown).toMatchObject({ style: "animated-style", title: "Working" });
    update("failure", "Failed", "why");
    expect(shown).toMatchObject({ style: "failure-style", title: "Failed", message: "why" });
  });

  describe("connect", () => {
    let fake: FakeBw;
    beforeEach(async () => {
      fake = await createFakeBw();
      for (const [name, value] of Object.entries(fake.env())) vi.stubEnv(name, value);
      api.getPreferenceValues.mockReturnValue({ bwPath: fake.bwPath });
    });
    afterEach(async () => {
      vi.unstubAllEnvs();
      await fake.cleanup();
    });

    it("uses the preferred bw, and stopServer ends the server it started", async () => {
      const client = await defaultServices.connect();
      expect((await client.status()).status).toBe("locked");
      expect(fake.spawns()).toHaveLength(1);
      expect(await defaultServices.stopServer()).toBe(true);
    });
  });
});
