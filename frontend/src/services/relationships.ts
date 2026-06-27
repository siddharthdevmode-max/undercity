/**
 * relationships.ts — Unified friend/enemy/target API
 */
import { apiCall } from "./api";

export type RelationshipType = "friend" | "enemy" | "target";

export type PlayerStatus = "online" | "hospital" | "jail" | "flying" | "offline";

export interface Relationship {
  id:         number;
  user_id:    number;
  target_id:  number;
  type:       RelationshipType;
  username:   string;
  level:      number;
  status:     PlayerStatus;
  is_mutual:  boolean;
  created_at: string;
}

export interface AllRelationships {
  friends:  Relationship[];
  enemies:  Relationship[];
  targets:  Relationship[];
}

export interface MutualCircle {
  mutualCircle: Relationship[];
  spouseName:   string | null;
}

export const relationshipsAPI = {
  // Get all
  getAll: () =>
    apiCall<AllRelationships>("/relationships"),

  // Get by type
  getByType: (type: RelationshipType) =>
    apiCall<{ relationships: Relationship[]; count: number; maxSlots: number }>(
      `/relationships/${type}`
    ),

  // Add
  add: (username: string, type: RelationshipType) =>
    apiCall<{ message: string; isMutual: boolean }>(
      "/relationships/add",
      { method: "POST", body: JSON.stringify({ username, type }) }
    ),

  // Remove
  remove: (type: RelationshipType, targetId: number) =>
    apiCall<{ message: string }>(
      `/relationships/${type}/${targetId}`,
      { method: "DELETE" }
    ),

  // Mutual circle (spouse's mutual friends)
  getMutualCircle: () =>
    apiCall<MutualCircle>("/relationships/mutual-circle"),
};
