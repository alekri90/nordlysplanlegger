/** What stands after ?q= in an address. Written twice it comes as a list: then the first one counts. */
export const oneParam = (value: string | string[] | undefined): string | undefined => (Array.isArray(value) ? value[0] : value);
