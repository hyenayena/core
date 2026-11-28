export const scrollHint = ({below, fresh = 0, keys = 'click or End'}: {below: number; fresh?: number; keys?: string}) => {
	const [count, what] = fresh > 0 ? [fresh, 'new rows'] : [below, 'rows below'];
	return `↓ ${count} ${count === 1 ? what.replace('rows', 'row') : what}${keys === '' ? '' : ` · ${keys}`}`;
};
