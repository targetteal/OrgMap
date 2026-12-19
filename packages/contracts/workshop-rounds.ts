export type DrawingWorkshopFrame = {
  id: string;
  drawingElementId: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RoundItem = {
  id: string;
  body: string;
  pageId?: string;
  drawingElementId?: string;
  count?: number;
};
export type WorkshopRound = {
  id: string;
  title: string;
  area: string;
  limit: number;
  closed: boolean;
  canClose: boolean;
  createdAt: string;
  endsAt: string | null;
  closedAt: string | null;
  items: RoundItem[];
  mine: string[];
};
export type RoundInbox = {
  rounds: WorkshopRound[];
  serverTime: string;
  candidates?: { total: number; areas: { id: string; label: string; count: number }[] };
};
export type RoundPulse = {
  latest: Pick<WorkshopRound, "id" | "closed" | "canClose" | "mine"> | null;
};
