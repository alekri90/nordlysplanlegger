/**
 * The front page uses only our own pictures (public/covers), served from the same address as the page:
 * visiting samlegjengen.no asks no one else for anything.
 */
export const PHOTOS = {
  dinner: '/covers/samle.jpg',
  dinnerSmall: '/covers/samle-480.jpg',
} as const;
