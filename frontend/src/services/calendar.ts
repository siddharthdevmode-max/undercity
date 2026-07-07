import { apiCall } from "./api";

export interface CalendarEvent {
  id: number;
  title: string;
  description: string;
  event_date: string;
  event_type: string;
  is_system: boolean;
  visible_to_all: boolean;
  category: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export const calendarAPI = {
  // General calendar (public events — no auth needed)
  getGeneralEvents: (month: string): Promise<{ events: CalendarEvent[] }> =>
    apiCall(`/calendar/general?month=${month}`),

  // Personal calendar (private — auth required)
  getPersonalEvents: (month: string): Promise<{ events: CalendarEvent[] }> =>
    apiCall(`/calendar/personal?month=${month}`),

  createPersonalEvent: (
    title: string,
    description: string,
    eventDate: string,
  ): Promise<CalendarEvent> =>
    apiCall("/calendar/personal", {
      method: "POST",
      body: JSON.stringify({ title, description, eventDate }),
    }),

  updatePersonalEvent: (
    id: number,
    title: string,
    description: string,
    eventDate: string,
  ): Promise<CalendarEvent> =>
    apiCall(`/calendar/personal/${id}`, {
      method: "PUT",
      body: JSON.stringify({ title, description, eventDate }),
    }),

  deletePersonalEvent: (id: number): Promise<void> =>
    apiCall(`/calendar/personal/${id}`, { method: "DELETE" }),
};
