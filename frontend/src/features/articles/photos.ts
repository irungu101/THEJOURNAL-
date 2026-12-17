import type { EditorialPhoto, PhotoAsset } from '../../types/article'

const photos = {
  hero: {
    src: '/images/editorial/photos/hero-640.jpg',
    srcSet:
      '/images/editorial/photos/hero-640.jpg 640w, /images/editorial/photos/hero-1280.jpg 1280w',
    alt: 'A young woman with long braids in a denim jacket looks back beside a stone city building.',
    width: 3115,
    height: 4672,
    photographer: 'nappy',
    photographerUrl: 'https://www.pexels.com/@nappy/',
    sourceUrl:
      'https://www.pexels.com/photo/photo-of-woman-wearing-denim-jacket-1757281/',
    objectPosition: 'center 42%',
  },
  attention: {
    src: '/images/editorial/photos/attention-640.jpg',
    srcSet:
      '/images/editorial/photos/attention-640.jpg 640w, /images/editorial/photos/attention-1280.jpg 1280w',
    alt: 'A woman reads a book at a table in a modern Lagos cafe.',
    width: 4080,
    height: 2720,
    photographer: 'Ninthgrid',
    photographerUrl: 'https://www.pexels.com/@ninthgrid-2149521550/',
    sourceUrl:
      'https://www.pexels.com/photo/african-woman-reading-in-a-lagos-cafe-30688916/',
  },
  ownPace: {
    src: '/images/editorial/photos/own-pace-640.jpg',
    srcSet:
      '/images/editorial/photos/own-pace-640.jpg 640w, /images/editorial/photos/own-pace-1280.jpg 1280w',
    alt: 'A woman relaxes on a sofa with a book in a bright, quiet living room.',
    width: 5760,
    height: 3840,
    photographer: 'Andrea Piacquadio',
    photographerUrl: 'https://www.pexels.com/@olly/',
    sourceUrl:
      'https://www.pexels.com/photo/woman-in-blue-shirt-and-black-pants-sitting-on-white-couch-3819532/',
  },
  home: {
    src: '/images/editorial/photos/home-640.jpg',
    srcSet:
      '/images/editorial/photos/home-640.jpg 640w, /images/editorial/photos/home-1280.jpg 1280w',
    alt: 'A warmly lit living room in Jos, Nigeria, with a window and a bookshelf full of books.',
    width: 3836,
    height: 5747,
    photographer: 'Jagaba Denis',
    photographerUrl: 'https://www.pexels.com/@jagaba/',
    sourceUrl:
      'https://www.pexels.com/photo/cozy-corner-with-bookshelf-in-nigerian-home-34631660/',
    objectPosition: 'center 48%',
  },
  homeFallback: {
    src: '/images/editorial/photos/home-fallback-640.jpg',
    srcSet:
      '/images/editorial/photos/home-fallback-640.jpg 640w, /images/editorial/photos/home-fallback-1280.jpg 1280w',
    alt: 'A bookshelf and a curtained window in a lived-in home in Jos, Nigeria.',
    width: 3853,
    height: 5771,
    photographer: 'Jagaba Denis',
    photographerUrl: 'https://www.pexels.com/@jagaba/',
    sourceUrl:
      'https://www.pexels.com/photo/cozy-living-room-with-bookshelf-in-jos-nigeria-34631659/',
    objectPosition: 'center 48%',
  },
  conversations: {
    src: '/images/editorial/photos/conversations-640.jpg',
    srcSet:
      '/images/editorial/photos/conversations-640.jpg 640w, /images/editorial/photos/conversations-1280.jpg 1280w',
    alt: 'A woman listens to a friend across a cafe table while they share coffee outside.',
    width: 3840,
    height: 2160,
    photographer: 'Vitaly Gariev',
    photographerUrl: 'https://www.pexels.com/@silverkblack/',
    sourceUrl:
      'https://www.pexels.com/photo/two-women-enjoying-coffee-at-outdoor-cafe-36765284/',
  },
  life: {
    src: '/images/editorial/photos/life-640.jpg',
    srcSet:
      '/images/editorial/photos/life-640.jpg 640w, /images/editorial/photos/life-1280.jpg 1280w',
    alt: 'A young woman pauses beside a textured stone wall along a city street.',
    width: 3291,
    height: 4936,
    photographer: 'Breston Kenya',
    photographerUrl: 'https://www.pexels.com/@breston-kenya-477564/',
    sourceUrl:
      'https://www.pexels.com/photo/young-african-american-female-leaning-on-building-wall-on-city-street-4204968/',
    objectPosition: 'center 40%',
  },
  differentViews: {
    src: '/images/editorial/photos/different-views-640.jpg',
    srcSet:
      '/images/editorial/photos/different-views-640.jpg 640w, /images/editorial/photos/different-views-1280.jpg 1280w',
    alt: 'A woman gestures while speaking with another attendee at a women’s gathering in Accra, Ghana.',
    width: 2500,
    height: 3500,
    photographer: 'Wo Nfoni Media',
    photographerUrl: 'https://www.pexels.com/@wo-nfoni-media-311038690/',
    sourceUrl: 'https://www.pexels.com/photo/a-woman-in-black-tank-top-14137652/',
    objectPosition: 'center 24%',
  },
} satisfies Record<string, PhotoAsset>

export const editorialPhotos = {
  hero: { ...photos.hero, fallback: photos.life },
  attention: { ...photos.attention, fallback: photos.ownPace },
  ownPace: { ...photos.ownPace, fallback: photos.attention },
  home: { ...photos.home, fallback: photos.homeFallback },
  conversations: { ...photos.conversations, fallback: photos.differentViews },
  life: { ...photos.life, fallback: photos.hero },
  differentViews: { ...photos.differentViews, fallback: photos.conversations },
} satisfies Record<string, EditorialPhoto>
