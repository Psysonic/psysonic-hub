// The hub's own version: shown in the web page's footer and in /health, and compared by the update notice.

/** A release tag: X.Y.Z or X.Y.Z-rc.N, with or without v. */
const RELEASE_TAG = /^v?(\d+\.\d+\.\d+)(-rc\.\d+)?$/;

/**
 * The running version. A release image is built from its tag and gets that tag as HUB_IMAGE_VERSION: a release
 * candidate's tag says what package.json cannot, because package.json already has the final version
 * (`0.5.0-rc.1` with package.json `0.5.0`). A tag of another version or anything else is ignored.
 */
export function runningVersion(imageVersion: string | undefined, packageVersion: string): string {
  const tag = RELEASE_TAG.exec(imageVersion?.trim() ?? '');
  return tag && tag[1] === packageVersion ? `${tag[1]}${tag[2] ?? ''}` : packageVersion;
}
