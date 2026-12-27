import { SUPABASE_URL } from './config';

export type Option = { id: string; name: string; price: number; default: boolean };
export type Group = { id: string; name: string; required: boolean; options: Option[] };
export type Category = { id: string; name: string; icon: string };
export type Item = {
  id: string;
  categoryId: string;
  name: string;
  price: number;
  description: string;
  image: string | null;
  best: boolean;
  soldOut: boolean;
  groupIds: string[];
};
export type Menu = { categories: Category[]; groups: Group[]; items: Item[] };
/** One line of a cart. `options` holds the ids of the chosen options. */
export type Line = { id: string; qty: number; options: string[]; note: string };

export const itemOf = (menu: Menu, id: string) => menu.items.find((i) => i.id === id);
export const groupsOf = (menu: Menu, item: Item) => menu.groups.filter((g) => item.groupIds.includes(g.id));
export const newLine = (menu: Menu, item: Item): Line => ({
  id: item.id,
  qty: 1,
  note: '',
  options: groupsOf(menu, item)
    .filter((g) => g.required)
    .map((g) => (g.options.find((o) => o.default) ?? g.options[0]).id),
});
const chosen = (menu: Menu, line: Line) => {
  const item = itemOf(menu, line.id);
  return item ? groupsOf(menu, item).flatMap((g) => g.options.filter((o) => line.options.includes(o.id)).map((o) => ({ ...o, extra: !g.required }))) : [];
};
/** For display before paying. The server works out the real price again. */
export const unitPrice = (menu: Menu, line: Line) => (itemOf(menu, line.id)?.price ?? 0) + chosen(menu, line).reduce((a, o) => a + o.price, 0);
export const optionText = (menu: Menu, line: Line) =>
  chosen(menu, line)
    .map((o) => (o.extra ? '+ ' : '') + o.name)
    .join(', ');
export const linesTotal = (menu: Menu, lines: Line[]) => lines.reduce((a, l) => a + unitPrice(menu, l) * l.qty, 0);
export const toggleOption = (group: Group, options: string[], id: string) => {
  if (group.required) return [...options.filter((o) => !group.options.some((g) => g.id === o)), id];
  return options.includes(id) ? options.filter((o) => o !== id) : [...options, id];
};
/** False when the dish or one of its options no longer exists, or a required choice is missing. */
export const lineFits = (menu: Menu, line: Line) => {
  const item = itemOf(menu, line.id);
  if (!item) return false;
  const groups = groupsOf(menu, item);
  const known = groups.flatMap((g) => g.options.map((o) => o.id));
  return line.options.every((o) => known.includes(o)) && groups.every((g) => !g.required || g.options.filter((o) => line.options.includes(o.id)).length === 1);
};

export const imageUrl = (path: string) => (path.startsWith('/') || path.startsWith('blob:') ? path : `${SUPABASE_URL}/storage/v1/object/public/shop-images/${path}`);
