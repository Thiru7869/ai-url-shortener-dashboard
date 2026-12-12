import { icon } from './ui'

export const sampleLink = 'https://short.example/launch'

const useCases = [
  { icon: 'chart', title: 'Track a sponsor campaign', description: 'Share the same campaign by email, WhatsApp, or social, then compare opens by channel in your dashboard.' },
  { icon: 'qr', title: 'Update a printed menu QR', description: 'Put a QR code on a table card. Update the destination when the menu changes and keep using the same print.' },
  { icon: 'clock', title: 'Share an event link', description: 'Send attendees one short address. Set it to expire after the event or send late visitors to a recap.' }
]

export const landing = `<div class="landing">
  <section class="demo-band" aria-labelledby="demoTitle">
    <div><h2 id="demoTitle">From long to shareable</h2>
      <p class="band-lead">Give a long address a readable name and a QR code you can save or print.</p>
      <a class="editor-return" id="toEditor" href="#/">Create a short link ${icon('arrow')}</a>
    </div>
    <figure class="demo" aria-label="Example short link and QR code">
      <div class="demo-before"><small>Original address</small><code>https://shop.example.com/collections/spring/products/limited-edition?source=newsletter</code></div>
      <div class="demo-after"><div><small>Example short link</small><code class="demo-short">short.example/launch</code></div><img id="demoQr" alt="" width="88" height="88"></div>
    </figure>
  </section>
  <section class="band" aria-labelledby="useTitle"><h2 id="useTitle">What you can do with it</h2>
    <ul class="cases">${useCases.map(({ icon: symbol, title, description }) => `<li><span class="use-icon">${icon(symbol)}</span><h3>${title}</h3><p>${description}</p></li>`).join('')}</ul>
  </section>
</div>`
