/** A bookmark that sends the page you're on to this app's Save page (the same page the phone Share menu uses).
 * No spaces or % signs: browsers percent-decode javascript: bookmarks before running them. */
export function bookmarklet(origin: string): string {
  return `javascript:void(open(${JSON.stringify(origin + '/save?url=')}+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title)))`;
}
