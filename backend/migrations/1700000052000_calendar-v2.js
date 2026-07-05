/* eslint-disable camelcase */

/**
 * Migration: calendar v2 — general events + personal events
 */

exports.up = (pgm) => {
  // Add type column to distinguish general vs personal
  pgm.addColumns("calendar_events", {
    event_type: {
      type: "varchar(20)",
      notNull: true,
      default: "personal",
    },
    is_system: {
      type: "boolean",
      notNull: true,
      default: false,
    },
    visible_to_all: {
      type: "boolean",
      notNull: true,
      default: false,
    },
    category: {
      type: "varchar(30)",
      notNull: false,
    },
    metadata: {
      type: "jsonb",
      notNull: true,
      default: "{}",
    },
  });

  pgm.addConstraint("calendar_events", "calendar_event_type_check",
    `CHECK (event_type IN ('personal', 'general', 'system'))`
  );

  pgm.createIndex("calendar_events", ["visible_to_all", "event_date"], {
    name: "idx_calendar_public_events",
    where: "visible_to_all = TRUE",
  });
};

exports.down = (pgm) => {
  pgm.dropConstraint("calendar_events", "calendar_event_type_check");
  pgm.dropColumns("calendar_events", [
    "event_type", "is_system", "visible_to_all", "category", "metadata",
  ]);
};
