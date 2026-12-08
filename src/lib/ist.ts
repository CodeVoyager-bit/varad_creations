/** The shop runs on India time; servers run on UTC. For <input type="datetime-local"> values. */
const IST_MS = 5.5 * 3600_000;

export const toIstInput = (d?: Date | null) => (d ? new Date(d.getTime() + IST_MS).toISOString().slice(0, 16) : "");
export const fromIstInput = (value: string) => (value ? new Date(`${value}+05:30`) : null);
