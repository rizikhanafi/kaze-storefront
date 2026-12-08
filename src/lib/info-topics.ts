/**
 * Static help topics. Kept in a module so `getStaticPaths` can reach them
 * (Astro hoists that function out of the page frontmatter scope).
 */
export interface Topic {
  slug: string;
  title: string;
  intro: string;
  sections: Array<{ heading: string; body: string }>;
}

export const topics: Topic[] = [
  {
    slug: 'shipping',
    title: 'Shipping',
    intro: 'Orders leave the studio within two business days, Monday to Friday.',
    sections: [
      {
        heading: 'Rates and times',
        body: 'Delivery is calculated at checkout for your address, so the figure you see before paying is the figure you are charged. Standard delivery usually arrives in 3 to 5 business days.',
      },
      {
        heading: 'Tracking',
        body: 'A tracking link lands in your inbox as soon as the parcel is scanned. If it has not arrived within 48 hours, message the studio and we will chase it.',
      },
      {
        heading: 'International',
        body: 'We ship to the US, Canada, UK and the EU. Duties and taxes are calculated at checkout so nothing is charged on delivery.',
      },
    ],
  },
  {
    slug: 'returns',
    title: 'Returns',
    intro: 'Thirty days, no questions, and we cover the return label on US orders.',
    sections: [
      {
        heading: 'How to return',
        body: 'Reply to your order email with the items you want to send back. We will issue a prepaid label and a QR code. Drop it at any carrier point within 30 days of delivery.',
      },
      {
        heading: 'Refunds',
        body: 'Refunds go back to the original payment method within five business days of the parcel arriving. We will email you the moment it is processed.',
      },
      {
        heading: 'Exchanges',
        body: 'Want another size? Order the replacement straight away so it does not sell out, and return the original. Sizes in small runs move quickly.',
      },
    ],
  },
  {
    slug: 'size-guide',
    title: 'Size guide',
    intro: 'Our pieces are cut true to size with a relaxed line. When between sizes, take the smaller one for a closer fit.',
    sections: [
      {
        heading: 'Tops',
        body: 'XS chest 34in, S 36in, M 38in, L 40in, XL 42in. Body length runs from 26in on the XS to 30in on the XL. Boxy styles sit 2in wider through the chest.',
      },
      {
        heading: 'Bottoms',
        body: 'Waist sizes are measured flat, in inches: 28, 30, 32, 34, 36. Denim is rigid, so it will relax about half a size after a week of wear.',
      },
      {
        heading: 'Shoes',
        body: 'Court sneakers run true to US sizing. If you wear a half size, size up. All footwear ships with a spare set of laces.',
      },
    ],
  },
  {
    slug: 'repairs',
    title: 'Repairs',
    intro: 'Every Kaze piece carries a lifetime repair promise on seams, zips and hardware.',
    sections: [
      {
        heading: 'What is covered',
        body: 'Split seams, failed zips, missing buttons and hardware. We also patch small holes in denim and knitwear where the fabric allows.',
      },
      {
        heading: 'How it works',
        body: 'Send a photo and your order number to the studio. We will confirm coverage and send a prepaid label. Repairs usually take seven to ten days.',
      },
      {
        heading: 'What is not covered',
        body: 'General wear, fading, and damage from alterations by another tailor. We will still quote a fix where we can.',
      },
    ],
  },
  {
    slug: 'privacy',
    title: 'Privacy and stored data',
    intro: 'What this site keeps on your device, why, and how to remove it.',
    sections: [
      {
        heading: 'What is stored',
        body: 'Three things, all needed for the store to work: your bag, your sign in session, and a note that you have seen the cookie notice. There is no analytics, no advertising and no third party tracking on this site.',
      },
      {
        heading: 'Where it is stored',
        body: 'In your browser, under keys beginning with kaze. Nothing is written to a cookie by the storefront itself. Your order details, name, address and email are held in the store database because an order cannot be fulfilled without them.',
      },
      {
        heading: 'How long it lasts',
        body: 'Your session lasts thirty days, and is extended while you keep using the site. It ends when you sign out. The bag lasts until you empty it or clear your browser data.',
      },
      {
        heading: 'How to remove it',
        body: 'Use Clear stored data on the cookie notice, or clear site data in your browser settings. Either one empties your bag and signs you out. Orders already placed are unaffected and remain in your account.',
      },
    ],
  },
];
