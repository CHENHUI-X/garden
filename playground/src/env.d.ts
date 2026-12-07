/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />
/// <reference types="../.astro/.d.ts" />
/// <reference types="../.astro/charm.d.ts" />

declare module "*?url" {
	const src: string;
	export default src;
}
