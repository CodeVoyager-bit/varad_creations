// Run daily inside the app container (Coolify → Scheduled Tasks): node scripts/maintenance.mjs
const res = await fetch("http://127.0.0.1:3000/api/cron/maintenance", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
console.log(res.status, await res.text());
process.exit(res.ok ? 0 : 1);
