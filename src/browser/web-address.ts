/** The address to open when I click a link, or null if what I typed isn't a web address. */
export function webAddress(link: string): string | null {
  const typed = link.trim();
  const address = /^www\./i.test(typed) ? `https://${typed}` : typed;
  if (!/^https?:\/\/\S+$/i.test(address) || !URL.canParse(address)) return null;
  return address;
}
