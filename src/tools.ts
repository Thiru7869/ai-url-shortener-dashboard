// Tools offered from the Tools page. Each entry is a link; separately hosted tools stay independent projects
// and are added here as { name, description, href: 'https://…', external: true }. Nothing else in this app depends on them.
export type Tool = { name: string; description: string; href: string; icon: 'grid' | 'eye' | 'link' | 'copy' | 'folder' | 'sliders'; external?: boolean }

export const tools: Tool[] = [
  { name: 'QR Studio', description: 'Make a branded QR code for a link, Wi-Fi network, or contact card.', href: '#qr', icon: 'grid' },
  { name: 'Link Inspector', description: 'See where a short link leads before you open it.', href: '#inspect', icon: 'eye' }
]

type PlannedTool = Pick<Tool, 'name' | 'description'> & {
  icon: Tool['icon'] | 'chart' | 'check' | 'clock' | 'lock' | 'qr' | 'table'
}

export const plannedToolGroups: { name: string; tools: PlannedTool[] }[] = [
  {
    name: 'Organization',
    tools: [
      { name: 'Notes', description: 'Save a sponsor’s brief or a coupon code right beside the link it belongs to.', icon: 'copy' },
      { name: 'Reminders', description: 'Get a nudge before a promo link expires or when it’s time to follow up with a client.', icon: 'clock' },
      { name: 'Checklists', description: 'Tick off the steps before going live. Test the QR code, approve the artwork, then publish.', icon: 'check' },
      { name: 'Projects', description: 'Keep the links, QR codes, and notes for one event or client together.', icon: 'folder' }
    ]
  },
  {
    name: 'Link management',
    tools: [
      { name: 'Link Tags', description: 'Label the links you share in a Story, a newsletter, or a flyer so you can tell where clicks came from.', icon: 'link' },
      { name: 'Link Templates', description: 'Save the settings for your weekly newsletter and reuse them for the next issue.', icon: 'copy' },
      { name: 'Bulk Links', description: 'Create links for a whole spreadsheet of products and retry any rows that need fixing.', icon: 'table' },
      { name: 'Link Schedule', description: 'Send people to a teaser today and switch the same link to the launch page tomorrow.', icon: 'clock' },
      { name: 'Locked Links', description: 'Share a draft or preview with people who have the password.', icon: 'lock' },
      { name: 'Link Pages', description: 'Put your event schedule, ticket link, and directions on one page visitors can bookmark.', icon: 'grid' }
    ]
  },
  {
    name: 'QR codes and reporting',
    tools: [
      { name: 'Batch QR', description: 'Make a separate QR code for every product or property on your list in one go.', icon: 'qr' },
      { name: 'Print QR', description: 'Lay out your QR codes on a sheet ready to print as table cards, flyers, or labels.', icon: 'grid' },
      { name: 'Contact Cards', description: 'Let someone scan your QR code and save your contact details at an event.', icon: 'folder' },
      { name: 'Click Stats', description: 'See whether your Instagram Story, newsletter, or printed QR brought in more visits.', icon: 'chart' },
      { name: 'Share Reports', description: 'Send your sponsor a results link or CSV with the clicks and QR scans they asked for.', icon: 'table' }
    ]
  }
]
