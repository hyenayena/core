export let lastId = 0;

/** An id for a printed line or a section of the console; ids only grow. */
export const newId = (): number => lastId++;

export let lastMountId = 0;

export const newMountId = (): number => lastMountId++;
