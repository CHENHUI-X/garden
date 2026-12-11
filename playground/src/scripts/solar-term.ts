export const SOLAR_TERMS: [number, number, string][] = [
	[1, 6, "小寒"],
	[1, 20, "大寒"],
	[2, 4, "立春"],
	[2, 19, "雨水"],
	[3, 5, "惊蛰"],
	[3, 20, "春分"],
	[4, 4, "清明"],
	[4, 20, "谷雨"],
	[5, 5, "立夏"],
	[5, 21, "小满"],
	[6, 5, "芒种"],
	[6, 21, "夏至"],
	[7, 7, "小暑"],
	[7, 22, "大暑"],
	[8, 7, "立秋"],
	[8, 23, "处暑"],
	[9, 7, "白露"],
	[9, 23, "秋分"],
	[10, 8, "寒露"],
	[10, 23, "霜降"],
	[11, 7, "立冬"],
	[11, 22, "小雪"],
	[12, 7, "大雪"],
	[12, 21, "冬至"],
];

export function beijingDateParts(now: Date): { month: number; day: number } {
	try {
		const parts = new Intl.DateTimeFormat("en-CA", {
			timeZone: "Asia/Shanghai",
			month: "2-digit",
			day: "2-digit",
		}).formatToParts(now);
		const month = Number(parts.find((p) => p.type === "month")?.value);
		const day = Number(parts.find((p) => p.type === "day")?.value);
		if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return { month, day };
	} catch {}
	return { month: now.getMonth() + 1, day: now.getDate() };
}

export function currentSolarTerm(now: Date): string {
	const { month, day } = beijingDateParts(now);
	let name = "冬至";
	for (const [tm, td, tn] of SOLAR_TERMS) {
		if (tm < month || (tm === month && td <= day)) name = tn;
	}
	return name;
}
