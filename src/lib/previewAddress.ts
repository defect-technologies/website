/** Site-kit hides a preview's concept banner when the page is opened with this flag. */
export function previewWithoutBanner(previewUrl: string): string {
  const url = new URL(previewUrl);
  url.searchParams.set("embed", "1");
  return url.toString();
}
