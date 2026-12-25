/** Prints a new key pair for new-order notifications: npx tsx scripts/push-keys.ts */
import { newVapidKeys } from "@/server/web-push";

const k = newVapidKeys();
console.log(`VAPID_PUBLIC_KEY=${k.publicKey}\nVAPID_PRIVATE_KEY=${k.privateKey}`);
