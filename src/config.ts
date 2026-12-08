import type { StoreSettings } from './lib/types';

/**
 * Store-wide configuration. Everything visual or editorial that is not a
 * product lives here so the data layer stays clean.
 */
export const store: StoreSettings = {
  currency: 'USD',
  // The promo code is real: `STILL10` exists in WooCommerce (see
  // `scripts/create-demo-coupons.php`) and is validated at checkout. The old
  // "free shipping over $150" claim was removed because this store has no
  // shipping zone configured, so nothing enforced that threshold.
  announcement: 'Mid season edit is live. Use code STILL10 for 10% off',
};

export const brand = {
  name: 'Kaze',
  shortName: 'Kaze',
  tagline: 'Quiet wardrobe staples, made to be worn out.',
  description:
    'Kaze is a small studio label making considered everyday clothing. Heavy cotton tees, honest denim and outerwear built to last.',
  email: 'studio@kaze.com',
  phone: '+1 (415) 555 0132',
  address: ['48 Alameda Street', 'San Francisco, CA 94103'],
  hours: 'Mon to Fri, 9am to 6pm PT',
};

export const navigation = {
  primary: [
    { label: 'Men', href: '/shop/men' },
    { label: 'Women', href: '/shop/women' },
    { label: 'Kids', href: '/shop/kids' },
    { label: 'New and featured', href: '/shop/new' },
  ],
  footer: {
    product: [
      { label: 'Tshirt', href: '/shop/tshirt' },
      { label: 'Jacket', href: '/shop/jacket' },
      { label: 'Shoes', href: '/shop/shoes' },
      { label: 'Pants', href: '/shop/pants' },
      { label: 'Suits', href: '/shop/suits' },
    ],
    categories: [
      { label: 'Men', href: '/shop/men' },
      { label: 'Women', href: '/shop/women' },
      { label: 'Kids', href: '/shop/kids' },
      { label: 'New and Featured', href: '/shop/new' },
    ],
    help: [
      { label: 'Shipping', href: '/info/shipping' },
      { label: 'Returns', href: '/info/returns' },
      { label: 'Size guide', href: '/info/size-guide' },
      { label: 'Contact', href: '/contact' },
    ],
  },
};

export const socials = [
  { label: 'Instagram', href: 'https://instagram.com' },
  { label: 'Facebook', href: 'https://facebook.com' },
  { label: 'Youtube', href: 'https://youtube.com' },
  { label: 'Twitter', href: 'https://twitter.com' },
];

export const trustPoints = [
  {
    title: 'Free returns',
    copy: '30 days, no questions. Send it back and we will sort the rest.',
  },
  {
    title: 'Made in small runs',
    copy: 'Limited batches from two family run mills we have used for years.',
  },
  {
    title: 'Carbon neutral delivery',
    copy: 'Every parcel is offset and packed in recycled mailers.',
  },
];
