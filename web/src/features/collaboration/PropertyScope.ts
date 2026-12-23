import { createContext } from "react";
import type { Field,Row } from "./CollectionData";
import type {
  LayoutEdit,EditProperty,
  StatusEdit,
  AddProperty,
} from "../../../../packages/content/property-edit";
export const PropertyScope = createContext<{
  fields: Field[]; rows?:Row[];
  update: (
    edit: LayoutEdit | EditProperty | StatusEdit | AddProperty,
    rowId?: string,
  ) => Promise<string | undefined>;
  hide?: (id: string) => void;
} | null>(null);
