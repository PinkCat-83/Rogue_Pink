// Checks a floor configuration before it is used to generate a map.

const RANGES = [
  ["min_corridor_length", "max_corridor_length", 1],
  ["min_rooms", "max_rooms", 2],
  // The exit is in the last main path room and can never be in the first one.
  ["min_main_path_rooms", "max_main_path_rooms", 2],
  ["min_room_size", "max_room_size", 2],
  ["min_corridors_per_room", "max_corridors_per_room", 1],
  ["min_obstacles", "max_obstacles", 0],
  ["min_events_per_corridor", "max_events_per_corridor", 0],
  ["min_events_per_room", "max_events_per_room", 0],
];

const CHANCES = ["corridor_continue_chance", "straight_chance", "extra_room_chance"];

// Returns a list of problems: { key, params }. An empty list means it is valid.
// `key` is a text id, so the interface can show it in any language.
export function validateFloorConfig(config) {
  const problems = [];
  const requireInteger = (field, lowest, highest = Infinity) => {
    const value = config[field];
    if (!Number.isInteger(value) || value < lowest) {
      problems.push({ key: "error.too_low", params: { field, limit: lowest } });
    } else if (value > highest) {
      problems.push({ key: "error.too_high", params: { field, limit: highest } });
    }
  };

  for (const [min, max, lowest] of RANGES) {
    requireInteger(min, lowest);
    requireInteger(max, lowest);
    if (config[min] > config[max]) {
      problems.push({ key: "error.min_over_max", params: { field: min, other: max } });
    }
  }
  for (const field of CHANCES) {
    if (!(config[field] >= 0 && config[field] <= 1)) {
      problems.push({ key: "error.chance", params: { field } });
    }
  }
  requireInteger("min_room_size_with_obstacles", 2);
  requireInteger("room_tiles_per_event", 1);
  // Each wall of a room holds one corridor at most.
  requireInteger("max_corridors_per_room", 2, 4);
  if (config.min_main_path_rooms > config.min_rooms) {
    problems.push({
      key: "error.min_over_max",
      params: { field: "min_main_path_rooms", other: "min_rooms" },
    });
  }
  // Keeps a typo such as 1000 rooms from freezing the page.
  requireInteger("max_rooms", 2, 40);
  requireInteger("max_room_size", 2, 30);
  requireInteger("max_corridor_length", 1, 60);
  return problems;
}
