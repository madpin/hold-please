// Acoustic room choices.
import { player, setParam } from "../../state/store";
import { ChipGroup, Section } from "./controls";

const options = [
  { value: "living", label: "Living room" },
  { value: "cabin", label: "Log cabin" },
  { value: "hall", label: "Stone hall" },
  { value: "outdoors", label: "Outdoors" },
];
export function RoomChips() {
  const current = player((s) => s.layers.fire?.params.room.kind);
  if (!current) return null;
  return (
    <Section label="Room">
      <ChipGroup
        label="Room"
        size="sm"
        options={options}
        value={current}
        onChange={(v) => setParam("room.kind", v)}
      />
    </Section>
  );
}
