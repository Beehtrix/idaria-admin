"use client";

import { BlueprintPane } from "./blueprint-pane";
import { PreviewChatPane } from "./preview-chat-pane";
import { SimpleChat } from "./simple-chat";

export function SimpleWorkspace({ pane }: { pane: "builder" | "preview" }) {
  return (
    <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(340px,1fr)] items-start gap-20 max-lg:grid-cols-1">
      {pane === "builder" ? <SimpleChat /> : <PreviewChatPane compact />}
      <BlueprintPane showingPreview={pane === "preview"} />
    </div>
  );
}
