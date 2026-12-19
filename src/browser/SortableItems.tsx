import {
  closestCenter, DndContext, type DragEndEvent, KeyboardSensor, type Modifier, PointerSensor, type UniqueIdentifier,
  useSensor, useSensors,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import type { ReactNode } from "react";
import type { Item } from "../shared/types.ts";
import type { Changes } from "./changes.ts";

const onlyUpAndDown: Modifier = ({ transform }) => ({ ...transform, x: 0 });

interface Props {
  items: Item[];
  changes: Changes;
  children: ReactNode;
}

/** Lets me drag the items in it up or down, with the mouse or the keyboard. */
export function SortableItems({ items, changes, children }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const title = (id: UniqueIdentifier) => items.find((item) => item.id === id)?.title ?? "";
  const place = (id: UniqueIdentifier) => `${items.findIndex((item) => item.id === id) + 1} of ${items.length}`;

  function drop({ active, over }: DragEndEvent) {
    const from = items.findIndex((item) => item.id === active.id);
    const to = items.findIndex((item) => item.id === over?.id);
    const item = items[from];
    const target = items[to];
    if (!item || !target || from === to) return;
    void changes.move(item, { side: to < from ? "above" : "below", of: target.id }, target);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[onlyUpAndDown]}
      onDragEnd={drop}
      accessibility={{
        screenReaderInstructions: {
          draggable: "Press Space to pick up the item, the arrow keys to move it, Space to drop it, Escape to cancel.",
        },
        announcements: {
          onDragStart: ({ active }) => `Picked up ${title(active.id)}.`,
          onDragOver: ({ active, over }) => (over ? `${title(active.id)} is at ${place(over.id)}.` : undefined),
          onDragEnd: ({ active, over }) => (over ? `Dropped ${title(active.id)} at ${place(over.id)}.` : undefined),
          onDragCancel: ({ active }) => `${title(active.id)} was not moved.`,
        },
      }}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}
