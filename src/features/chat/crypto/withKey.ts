/** Does something with the last key of a chat, and once more with a new one when somebody changed it in between. */
export async function withKey<T>(work: (fresh: boolean) => Promise<T>): Promise<T> {
  for (let turn = 0; ; turn++) {
    try {
      return await work(turn > 0);
    } catch (err) {
      if ((err as { code?: string }).code !== 'CH001' || turn === 3) throw err;
    }
  }
}
