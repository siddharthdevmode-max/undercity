/**
 * notifications.ts — Frontend notification service
 */
import { apiCall } from "./api";

export interface AppNotification {
  id:         number;
  user_id:    number;
  type:       string;
  title:      string;
  message:    string;
  link:       string | null;
  metadata:   Record<string, unknown>;
  read_at:    string | null;
  created_at: string;
}

export interface NotificationsResponse {
  data:       AppNotification[];
  pagination: { page: number; total: number; totalPages: number };
  unread:     number;
}

export const notificationsAPI = {
  getAll: (page = 1): Promise<NotificationsResponse> =>
    apiCall<NotificationsResponse>(`/notifications?page=${page}`),

  getUnread: (): Promise<{ unread: number }> =>
    apiCall<{ unread: number }>("/notifications/unread"),

  markAllRead: (): Promise<{ message: string }> =>
    apiCall("/notifications/read-all", { method: "POST", body: "{}" }),

  markRead: (id: number): Promise<{ message: string }> =>
    apiCall(`/notifications/${id}/read`, { method: "POST", body: "{}" }),

  delete: (id: number): Promise<{ message: string }> =>
    apiCall(`/notifications/${id}`, { method: "DELETE" }),
};
