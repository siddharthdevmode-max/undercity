/**
 * friends.ts — Frontend API service for Friend system
 */
import { apiCall } from "./api";

export interface Friend {
  id:         number;
  friend_id:  number;
  username:   string;
  level:      number;
  created_at: string;
}

export const friendsAPI = {
  getAll: () =>
    apiCall<{ friends: Friend[]; count: number; maxSlots: number }>("/friends"),

  add: (username: string) =>
    apiCall<{ message: string; friend: Friend }>(
      "/friends/add",
      { method: "POST", body: JSON.stringify({ username }) }
    ),

  remove: (friendId: number) =>
    apiCall<{ message: string }>(
      `/friends/${friendId}`,
      { method: "DELETE" }
    ),
};
