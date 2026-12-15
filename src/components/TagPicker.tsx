import { useStore } from '../data/store';
import { run, supabase } from '../data/supabase';

export function TagPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { data } = useStore();
  return (
    <fieldset className="chips wide">
      <legend>Behaviour observations</legend>
      {data.tags.map((t) => (
        <label key={t.id} className={value.includes(t.id) ? 'on' : ''}>
          <input type="checkbox" checked={value.includes(t.id)} onChange={(e) => onChange(e.target.checked ? [...value, t.id] : value.filter((v) => v !== t.id))} />
          {t.label}
        </label>
      ))}
    </fieldset>
  );
}
export async function saveTags(tradeId: string, before: string[], after: string[]) {
  const add = after.filter((id) => !before.includes(id)), remove = before.filter((id) => !after.includes(id));
  if (add.length) await run(supabase.from('trade_tag_assignments').insert(add.map((tag_id) => ({ trade_id: tradeId, tag_id }))));
  if (remove.length) await run(supabase.from('trade_tag_assignments').delete().eq('trade_id', tradeId).in('tag_id', remove));
}
