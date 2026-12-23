import type { GeneratedFileSpec, VexTemplateId } from '../types/generatedFiles.ts';

export interface VexStarterTemplate {
  id: VexTemplateId;
  title: string;
  subtitle: string;
  fileBadge: string;
  buildSpec: () => GeneratedFileSpec;
}

export const VEX_STARTER_TEMPLATES: VexStarterTemplate[] = [
  {
    id: 'portfolio',
    title: 'Portfolio',
    subtitle: 'Responsive dark developer portfolio with projects, skills & contact form.',
    fileBadge: 'ZIP · HTML/CSS/JS',
    buildSpec: () => ({
      id: `tpl-portfolio-${Date.now()}`,
      name: 'developer-portfolio.zip',
      type: 'zip',
      mimeType: 'application/zip',
      summary: 'Complete responsive black & white developer portfolio with interactive filter and contact validation.',
      content: 'index.html\nstyle.css\nscript.js',
      entries: [
        {
          path: 'index.html',
          content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Alex Rivera — Developer Portfolio</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <header class="nav">
    <a class="brand" href="#top">AR.</a>
    <nav class="nav-links">
      <a href="#projects">Projects</a>
      <a href="#about">About</a>
      <a href="#contact">Contact</a>
    </nav>
  </header>

  <main id="top" class="container">
    <section class="hero">
      <p class="eyebrow">SOFTWARE DEVELOPER &amp; DESIGNER</p>
      <h1>Building fast, minimal web &amp; mobile experiences.</h1>
      <p class="lead">I design and ship reliable software with clean interfaces and practical engineering.</p>
      <div class="actions">
        <a href="#projects" class="btn btn-primary">View Work</a>
        <a href="#contact" class="btn btn-secondary">Get in Touch</a>
      </div>
    </section>

    <section id="projects" class="section">
      <div class="section-head">
        <h2>Selected Projects</h2>
        <div class="filters" role="group" aria-label="Filter projects">
          <button class="filter-btn active" data-filter="all">All</button>
          <button class="filter-btn" data-filter="web">Web</button>
          <button class="filter-btn" data-filter="tools">Tools</button>
        </div>
      </div>
      <div class="grid" id="projectGrid">
        <article class="card" data-category="web">
          <span class="tag">Web</span>
          <h3>Pulse Dashboard</h3>
          <p>Real-time analytics workspace with responsive charts and keyboard navigation.</p>
        </article>
        <article class="card" data-category="tools">
          <span class="tag">Tools</span>
          <h3>SnapDiff CLI</h3>
          <p>Fast terminal diff tool for comparing config files and JSON schemas.</p>
        </article>
        <article class="card" data-category="web">
          <span class="tag">Web</span>
          <h3>MonoStore</h3>
          <p>Lightweight storefront with instant search, cart persistence, and dark theme.</p>
        </article>
      </div>
    </section>

    <section id="about" class="section about">
      <h2>About</h2>
      <p>Focused on TypeScript, React, Node.js, and accessible UI craft. Available for freelance builds and collaborations.</p>
      <ul class="skills">
        <li>TypeScript</li>
        <li>React</li>
        <li>Node.js</li>
        <li>HTML &amp; CSS</li>
        <li>Python</li>
        <li>SQL</li>
      </ul>
    </section>

    <section id="contact" class="section">
      <h2>Contact</h2>
      <form id="contactForm" class="contact-form">
        <label>Name <input type="text" name="name" required placeholder="Your name" /></label>
        <label>Email <input type="email" name="email" required placeholder="you@example.com" /></label>
        <label>Message <textarea name="message" rows="4" required placeholder="Tell me about your project..."></textarea></label>
        <button type="submit" class="btn btn-primary">Send Message</button>
        <p id="formStatus" class="status" role="status"></p>
      </form>
    </section>
  </main>

  <footer class="footer">© 2026 Alex Rivera · Built with VEX AI</footer>
  <script src="script.js"></script>
</body>
</html>`,
        },
        {
          path: 'style.css',
          content: `:root {
  --bg: #09090b;
  --surface: #121215;
  --border: #27272a;
  --text: #fafafa;
  --muted: #a1a1aa;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html { scroll-behavior: smooth; }
body {
  background: var(--bg);
  color: var(--text);
  font-family: Inter, system-ui, -apple-system, sans-serif;
  line-height: 1.6;
}
.nav {
  position: sticky; top: 0; z-index: 10;
  display: flex; align-items: center; justify-content: space-between;
  padding: 16px 24px;
  background: rgba(9, 9, 11, 0.9);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.brand { color: var(--text); font-weight: 800; text-decoration: none; letter-spacing: 0.06em; }
.nav-links { display: flex; gap: 20px; }
.nav-links a { color: var(--muted); text-decoration: none; font-size: 14px; }
.nav-links a:hover { color: var(--text); }
.container { max-width: 960px; margin: 0 auto; padding: 0 24px; }
.hero { padding: 88px 0 64px; }
.eyebrow { color: var(--muted); font-size: 12px; letter-spacing: 0.16em; margin-bottom: 16px; }
h1 { font-size: clamp(2rem, 5vw, 3.4rem); line-height: 1.1; max-width: 18ch; }
.lead { color: var(--muted); max-width: 52ch; margin-top: 18px; font-size: 17px; }
.actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 28px; }
.btn {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 12px 20px; border-radius: 10px; font-weight: 600; font-size: 14px;
  text-decoration: none; border: 1px solid var(--border); cursor: pointer;
}
.btn-primary { background: var(--text); color: var(--bg); border-color: var(--text); }
.btn-primary:hover { opacity: 0.9; }
.btn-secondary { background: var(--surface); color: var(--text); }
.section { padding: 48px 0; border-top: 1px solid var(--border); }
.section-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 24px; }
h2 { font-size: 24px; }
.filters { display: flex; gap: 8px; }
.filter-btn {
  padding: 8px 14px; border-radius: 8px; border: 1px solid var(--border);
  background: var(--surface); color: var(--muted); cursor: pointer; font-size: 13px;
}
.filter-btn.active { background: var(--text); color: var(--bg); border-color: var(--text); }
.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; }
.card {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 14px; padding: 20px; transition: border-color 0.2s, transform 0.2s;
}
.card:hover { border-color: #52525b; transform: translateY(-2px); }
.tag { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.1em; }
.card h3 { margin: 8px 0 6px; font-size: 18px; }
.card p { color: var(--muted); font-size: 14px; }
.skills { list-style: none; display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.skills li { padding: 6px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; background: var(--surface); }
.contact-form { display: grid; gap: 14px; max-width: 480px; margin-top: 16px; }
.contact-form label { display: grid; gap: 6px; font-size: 13px; color: var(--muted); }
.contact-form input, .contact-form textarea {
  width: 100%; padding: 12px; border-radius: 10px;
  border: 1px solid var(--border); background: var(--surface); color: var(--text);
  font-family: inherit; font-size: 14px;
}
.status { font-size: 13px; color: #a1a1aa; min-height: 20px; }
.footer { text-align: center; padding: 36px 24px; color: #71717a; font-size: 13px; border-top: 1px solid var(--border); margin-top: 40px; }`,
        },
        {
          path: 'script.js',
          content: `const filterBtns = document.querySelectorAll('.filter-btn');
const cards = document.querySelectorAll('#projectGrid .card');

filterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    filterBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const target = btn.getAttribute('data-filter');
    cards.forEach((card) => {
      const cat = card.getAttribute('data-category');
      card.style.display = target === 'all' || cat === target ? 'block' : 'none';
    });
  });
});

const form = document.getElementById('contactForm');
const statusEl = document.getElementById('formStatus');
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const data = new FormData(form);
  const name = String(data.get('name') || '').trim();
  if (!name) {
    statusEl.textContent = 'Please enter your name.';
    return;
  }
  statusEl.textContent = 'Thanks, ' + name + '! Your message is ready to connect to your backend endpoint.';
  form.reset();
});`,
        },
      ],
    }),
  },
  {
    id: 'landing-page',
    title: 'Landing page',
    subtitle: 'Product launch page with hero, features, pricing & signup modal.',
    fileBadge: 'HTML · Single file',
    buildSpec: () => ({
      id: `tpl-landing-${Date.now()}`,
      name: 'product-landing-page.html',
      type: 'html',
      mimeType: 'text/html;charset=utf-8',
      summary: 'Complete monochrome product landing page with responsive layout, pricing toggle, and waitlist modal.',
      content: `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Kova — Focus Workspace</title>
  <style>
    :root { --bg:#09090b; --card:#111114; --line:#27272a; --fg:#fafafa; --muted:#a1a1aa; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { background:var(--bg); color:var(--fg); font-family:system-ui,-apple-system,sans-serif; line-height:1.55; }
    .wrap { max-width:1040px; margin:0 auto; padding:0 20px; }
    header { display:flex; align-items:center; justify-content:space-between; padding:18px 0; border-bottom:1px solid var(--line); }
    .logo { font-weight:800; letter-spacing:0.08em; }
    .btn { background:var(--fg); color:var(--bg); border:1px solid var(--fg); padding:10px 18px; border-radius:10px; font-weight:600; font-size:14px; cursor:pointer; }
    .btn.ghost { background:transparent; color:var(--fg); border-color:var(--line); }
    .hero { text-align:center; padding:80px 0 60px; }
    .hero h1 { font-size:clamp(2.1rem,6vw,4rem); line-height:1.06; max-width:16ch; margin:0 auto; }
    .hero p { color:var(--muted); max-width:50ch; margin:20px auto 30px; font-size:17px; }
    .features { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:16px; padding:40px 0; }
    .card { background:var(--card); border:1px solid var(--line); border-radius:14px; padding:22px; }
    .card h3 { font-size:17px; margin-bottom:8px; }
    .card p { color:var(--muted); font-size:14px; }
    .pricing { padding:48px 0; text-align:center; }
    .toggle { display:inline-flex; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:4px; margin:16px 0 28px; gap:4px; }
    .toggle button { background:transparent; border:0; color:var(--muted); padding:8px 14px; border-radius:8px; cursor:pointer; font-size:13px; }
    .toggle button.active { background:var(--fg); color:var(--bg); font-weight:600; }
    .tiers { display:grid; grid-template-columns:repeat(auto-fit,minmax(250px,1fr)); gap:16px; text-align:left; }
    .price { font-size:32px; font-weight:800; margin:10px 0; }
    footer { border-top:1px solid var(--line); text-align:center; color:#71717a; font-size:13px; padding:28px 0; margin-top:40px; }
    dialog { background:var(--card); color:var(--fg); border:1px solid var(--line); border-radius:16px; padding:24px; max-width:380px; width:90%; margin:auto; }
    dialog::backdrop { background:rgba(0,0,0,0.75); }
    dialog input { width:100%; padding:11px 12px; border-radius:10px; border:1px solid var(--line); background:var(--bg); color:var(--fg); margin:12px 0; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <span class="logo">KOVA</span>
      <button class="btn" id="openWaitlist">Join Waitlist</button>
    </header>
    <section class="hero">
      <h1>Ship faster without the noise.</h1>
      <p>Kova organizes tasks, notes, and release checklists into one calm workspace built for small teams.</p>
      <button class="btn" id="heroCta">Start Free</button>
    </section>
    <section class="features">
      <div class="card"><h3>Instant Focus</h3><p>Keep only today's top priorities visible so your team finishes what matters.</p></div>
      <div class="card"><h3>Zero Clutter</h3><p>Keyboard-first monochrome UI designed for long work sessions.</p></div>
      <div class="card"><h3>Clean Exports</h3><p>Download release logs and summaries anytime with one click.</p></div>
    </section>
    <section class="pricing">
      <h2>Simple Pricing</h2>
      <div class="toggle">
        <button class="active" data-bill="monthly">Monthly</button>
        <button data-bill="yearly">Yearly (Save 20%)</button>
      </div>
      <div class="tiers">
        <div class="card"><h3>Starter</h3><div class="price">$0</div><p>For solo builders testing ideas.</p></div>
        <div class="card"><h3>Pro</h3><div class="price" id="proPrice">$12/mo</div><p>Unlimited projects, exports, and team sharing.</p></div>
      </div>
    </section>
    <footer>© 2026 Kova · Built with VEX AI</footer>
  </div>
  <dialog id="waitlistModal">
    <h3>Join the Kova waitlist</h3>
    <p style="color:#a1a1aa;font-size:13px;margin-top:6px;">Get notified when early access opens.</p>
    <form id="waitlistForm">
      <input type="email" id="waitlistEmail" required placeholder="you@example.com" />
      <div style="display:flex;gap:8px;justify-content:flex-end;">
        <button type="button" class="btn ghost" id="closeModal">Cancel</button>
        <button type="submit" class="btn">Notify Me</button>
      </div>
      <p id="waitlistMsg" style="color:#a1a1aa;font-size:12px;margin-top:10px;"></p>
    </form>
  </dialog>
  <script>
    const modal = document.getElementById('waitlistModal');
    const proPrice = document.getElementById('proPrice');
    document.getElementById('openWaitlist').onclick = () => modal.showModal();
    document.getElementById('heroCta').onclick = () => modal.showModal();
    document.getElementById('closeModal').onclick = () => modal.close();
    document.querySelectorAll('.toggle button').forEach((btn) => {
      btn.onclick = () => {
        document.querySelectorAll('.toggle button').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        proPrice.textContent = btn.dataset.bill === 'yearly' ? '$9.60/mo' : '$12/mo';
      };
    });
    document.getElementById('waitlistForm').onsubmit = (e) => {
      e.preventDefault();
      const email = document.getElementById('waitlistEmail').value.trim();
      document.getElementById('waitlistMsg').textContent = 'Added ' + email + ' to your local preview waitlist.';
    };
  </script>
</body>
</html>`,
    }),
  },
  {
    id: 'resume',
    title: 'Resume',
    subtitle: 'Clean ATS-friendly resume ready to print or export as PDF.',
    fileBadge: 'PDF · Printable',
    buildSpec: () => ({
      id: `tpl-resume-${Date.now()}`,
      name: 'resume-template.pdf',
      type: 'pdf',
      mimeType: 'application/pdf',
      summary: 'Structured ATS-ready resume PDF you can edit and re-download anytime.',
      content: JSON.stringify(
        {
          title: 'Jordan Santos',
          subtitle: 'Full-Stack Developer  |  jordan@example.com  |  github.com/jordansantos  |  Manila, PH',
          sections: [
            {
              heading: 'Summary',
              body: 'Product-focused software developer with experience building fast web apps, REST APIs, and mobile-friendly interfaces using TypeScript, React, Node.js, and Python.',
            },
            {
              heading: 'Experience',
              body: 'Frontend Engineer — Northstar Labs (2024 – Present)',
              bullets: [
                'Built responsive dashboard workflows used by 12,000+ monthly active users.',
                'Reduced initial bundle load time by 38% via code splitting and lazy loading.',
                'Collaborated with backend engineers to standardize JSON API error handling.',
              ],
            },
            {
              heading: 'Projects',
              bullets: [
                'VEX Workspace — Browser-based code viewer and archive exporter using JSZip.',
                'TaskPulse — Lightweight CLI & web tracker built with Node.js and SQLite.',
              ],
            },
            {
              heading: 'Skills',
              table: [
                ['Languages', 'Frameworks', 'Tools'],
                ['TypeScript, JavaScript, Python, SQL', 'React, Node.js, Express, Tailwind', 'Git, GitHub, Vite, Docker'],
              ],
            },
            {
              heading: 'Education',
              body: 'B.S. Computer Science — State University (2020 – 2024)',
            },
          ],
          footer: 'Jordan Santos · Resume · Edit in VEX Drive to customize',
        },
        null,
        2
      ),
    }),
  },
  {
    id: 'discord-bot',
    title: 'Discord bot',
    subtitle: 'Ready-to-run discord.js v14 bot with slash commands & README.',
    fileBadge: 'ZIP · Node.js',
    buildSpec: () => ({
      id: `tpl-discord-bot-${Date.now()}`,
      name: 'discord-bot-starter.zip',
      type: 'zip',
      mimeType: 'application/zip',
      summary: 'Complete discord.js v14 starter with /ping and /help commands, deploy script, .env.example, and setup README.',
      content: 'index.js\ndeploy-commands.js\npackage.json\n.env.example\nREADME.md',
      entries: [
        {
          path: 'package.json',
          content: `{
  "name": "vex-discord-bot",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node index.js",
    "deploy": "node deploy-commands.js"
  },
  "dependencies": {
    "discord.js": "^14.16.3",
    "dotenv": "^16.4.7"
  }
}`,
        },
        {
          path: '.env.example',
          content: `DISCORD_TOKEN=your_bot_token_here
DISCORD_CLIENT_ID=your_application_client_id
DISCORD_GUILD_ID=optional_test_server_id`,
        },
        {
          path: 'deploy-commands.js',
          content: `import 'dotenv/config';
import { REST, Routes, SlashCommandBuilder } from 'discord.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
  console.error('Missing DISCORD_TOKEN or DISCORD_CLIENT_ID in .env');
  process.exit(1);
}

const commands = [
  new SlashCommandBuilder().setName('ping').setDescription('Replies with bot latency'),
  new SlashCommandBuilder().setName('help').setDescription('Lists available commands'),
  new SlashCommandBuilder()
    .setName('say')
    .setDescription('Repeats your text safely')
    .addStringOption((opt) =>
      opt.setName('text').setDescription('Text to echo').setRequired(true)
    ),
].map((cmd) => cmd.toJSON());

const rest = new REST({ version: '10' }).setToken(token);

try {
  const route = guildId
    ? Routes.applicationGuildCommands(clientId, guildId)
    : Routes.applicationCommands(clientId);
  await rest.put(route, { body: commands });
  console.log('Successfully registered', commands.length, 'slash commands.');
} catch (err) {
  console.error('Failed to register slash commands:', err);
  process.exit(1);
}`,
        },
        {
          path: 'index.js',
          content: `import 'dotenv/config';
import { Client, Events, GatewayIntentBits } from 'discord.js';

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Missing DISCORD_TOKEN in environment. Copy .env.example to .env first.');
  process.exit(1);
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

client.once(Events.ClientReady, (readyClient) => {
  console.log('Logged in as ' + readyClient.user.tag);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  try {
    if (interaction.commandName === 'ping') {
      const latency = Math.max(0, Date.now() - interaction.createdTimestamp);
      await interaction.reply({ content: 'Pong! Latency: ' + latency + 'ms' });
      return;
    }

    if (interaction.commandName === 'help') {
      await interaction.reply({
        content: 'Available commands:\\n- /ping — Check bot latency\\n- /help — Show this help message\\n- /say <text> — Echo a message',
        ephemeral: true,
      });
      return;
    }

    if (interaction.commandName === 'say') {
      const text = interaction.options.getString('text', true).slice(0, 500);
      await interaction.reply({
        content: text,
        allowedMentions: { parse: [] },
      });
    }
  } catch (err) {
    console.error('Command error:', err);
    const msg = { content: 'Something went wrong running that command.', ephemeral: true };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(msg).catch(() => {});
    } else {
      await interaction.reply(msg).catch(() => {});
    }
  }
});

client.login(token).catch((err) => {
  console.error('Login failed:', err);
  process.exit(1);
});`,
        },
        {
          path: 'README.md',
          content: `# VEX AI Discord Bot Starter

## Setup
1. Run \`npm install\`
2. Copy \`.env.example\` to \`.env\` and fill in your Discord bot token and client ID.
3. Run \`npm run deploy\` to register slash commands.
4. Run \`npm start\` to launch the bot.

## Commands
- \`/ping\` — Check latency
- \`/help\` — List commands
- \`/say <text>\` — Echo text safely with mentions disabled`,
        },
      ],
    }),
  },
];
