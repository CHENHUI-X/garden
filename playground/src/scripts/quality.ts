export type QualityTier = "low" | "mid" | "high";

const nav = navigator as Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
};

const memory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : undefined;
const cores = nav.hardwareConcurrency || 4;
const saveData = nav.connection?.saveData === true;
const viewport = Math.min(window.innerWidth, window.innerHeight);

// Safari has no deviceMemory; keep it in the middle tier so iPhones are not
// mistaken for low-end Android hardware purely by core count.
export const quality: QualityTier = saveData
  || (memory !== undefined && memory <= 4)
  || cores <= 2
  || (memory === undefined && cores <= 4 && viewport <= 360)
  ? "low"
  : memory !== undefined && memory >= 8 && cores >= 8 && window.innerWidth >= 1024
    ? "high"
    : "mid";

export const lowPower = quality === "low";

export const dprCap = quality === "high" ? 2 : quality === "mid" ? 1.75 : 1.5;

document.documentElement.dataset.quality = quality;
document.documentElement.classList.toggle("low-power", lowPower);
