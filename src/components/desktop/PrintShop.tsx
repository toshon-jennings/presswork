import { useState } from "react";
import { PRINT_SHOP } from "../../model/printShop";
import type { Doc } from "../../model/types";
import { PageView } from "../PageView";

export function PrintShop({ onOpen }: { onOpen: (doc: Doc) => void }) {
  const [items] = useState(() => PRINT_SHOP.map((item) => ({ ...item, preview: item.build() })));
  return (
    <div className="printshop">
      <p>Three publications from an old hard drive. Open one and change anything you like.</p>
      <div className="printshop-files">
        {items.map(({ file, preview, build }) => (
          <button key={file} type="button" onClick={() => onOpen(build())}>
            <span className="printshop-thumb" inert>
              <PageView doc={preview} page={preview.pages[0]} scale={150 / Math.max(preview.pageW, preview.pageH)} />
            </span>
            {file}
          </button>
        ))}
      </div>
    </div>
  );
}
