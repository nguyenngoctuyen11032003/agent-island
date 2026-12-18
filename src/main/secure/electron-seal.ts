/** Nối `Seal` với `safeStorage` thật của Electron (nơi DUY NHẤT trong app import `safeStorage`). */
import { safeStorage } from "electron";
import { createSeal } from "./seal";

export const seal = createSeal(() => safeStorage);
