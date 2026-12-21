import { dhhImages, projectImages } from "./data";

/**
 * 20px previews of the project screenshots, inlined so a frame is never
 * empty: they paint with the HTML, sit under the real image while it loads,
 * and stay if it fails. Regenerate one when its screenshot changes.
 */
const previews: Record<string, string> = {
  [dhhImages.website]:
    "data:image/webp;base64,UklGRmAAAABXRUJQVlA4IFQAAADwAwCdASoUAAwAPtFUo0uoJKMhsAgBABoJZwDImCHdfmQkr0l2EOAAAP70/hDh8LIwbTXDLW7BIzehRENEojRZHDezVLi+gqM4oPSP3CNObRXaAAA=",
  [projectImages.eucareerserwis]:
    "data:image/webp;base64,UklGRngAAABXRUJQVlA4IGwAAACwAwCdASoUAAwAPrVInkmnJCKhMAgA4BaJYwAAXoOc2BIye+xiAAD+68RD+/2r7Zw+sZ36B9+c6jQC7pPxn5i6/a9EtK374DP+uZzLLeVKN4Rb9p2FjpjgkjVubXfiEjee8h6c+L6H47r0AAA=",
  [projectImages.eucrm]:
    "data:image/webp;base64,UklGRlQAAABXRUJQVlA4IEgAAAAwAwCdASoUAAwAPrVInkmnJCKhMAgA4BaJaQAAWp61atQAAP7yZMnt+Y81ChSm97fcUK0qXtTFUncKMtZjXEo4gbNoUosPIAA=",
  [projectImages.euprimeserwis]:
    "data:image/webp;base64,UklGRoIAAABXRUJQVlA4IHYAAADQAwCdASoUAAwAPrVInkmnJCKhMAgA4BaJZQCdACHckaCkqu1X6YAA/jR9rzTp0iMFNArE1DSrcETj6W5of4Ts6e/hB95lp18z7epQx9VBnqsgq3MpPdHHFdivQI+qwkhvb1r8CU3sKNZIWS+cTZ4rFblt+oAA",
  [projectImages.euworksupport]:
    "data:image/webp;base64,UklGRo4AAABXRUJQVlA4IIIAAAAwBACdASoUAAwAPrVInkmnJCKhMAgA4BaJZwAD5GoSPj6yKzvxMTwvWAAA/vc7diFGaqpH1sEH5rPEzEb2nPt7bgM9OuNzTt0r4hb7mE79LBH1k1O7wOirxTJvgMWiV0j5Q+TI6sQ6yFNfil3evTg6cwyT6iGoWV5/fBv8z7fanAAA",
  [projectImages.hackathonwallah]:
    "data:image/webp;base64,UklGRlIAAABXRUJQVlA4IEYAAACwAwCdASoUAAwAPrVInkmnJCKhMAgA4BaJaQAAW+sibxP5anoIAAD+9zi0U0N0ojOEnyuHIRVRFRFTVUj1bJ8CDsWYUAAA",
  [projectImages.invoice]:
    "data:image/webp;base64,UklGRnYAAABXRUJQVlA4IGoAAADQAwCdASoUAAwAPrVInkmnJCKhMAgA4BaJQBOgA+YuT3MTJOPsfoAA/oaupOW7/njvA5oNR5i21ELqZ9VJtIJ7V+cYcuWFrx647wpFGGnwB73KjXEkrK8Rb42Ogehjpt/rKI9UtqTSlQAA",
  [projectImages.learnifi]:
    "data:image/webp;base64,UklGRooAAABXRUJQVlA4IH4AAAAQBACdASoUAAwAPrVKnkonJCKhsAgA4BaJQBOmUABsD6zPTS8xdiBjAAD+9Do8sANExJPOOGzAH40D1zubpkEI6nZs6q1hZD3Q0Uf3yJS3mtR0V9xYGyjbR+ylRWOgpHWTuDrAgTn94i29ybp+mgmozm7x/bKQEVAUXNXYAAA=",
};

/** CSS `background-image` value for a screenshot's preview, if it has one. */
export function shotPreview(src: string): string | undefined {
  const preview = previews[src];
  return preview ? `url("${preview}")` : undefined;
}
