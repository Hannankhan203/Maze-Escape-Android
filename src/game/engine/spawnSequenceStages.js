export const SPAWN_SEQUENCE_STAGES = Object.freeze({
  IDLE: 'idle',
  ELEVATOR_DESCEND: 'elevator_descend',
  ELEVATOR_IMPACT: 'elevator_impact',
  ELEVATOR_SETTLE: 'elevator_settle',
  IDLE_RECOVER: 'idle_recover',
  TURN_TO_EXIT: 'turn_to_exit',
  WALK_OFF: 'walk_off',
  SETTLE: 'settle',
  COMPLETED: 'completed',
});

export const EXTRACTION_SEQUENCE_STAGES = Object.freeze({
  IDLE: 'idle',
  APPROACH_TURN: 'approach_turn',
  WALK_TO_THRESHOLD: 'walk_to_threshold',
  CLIMB_THRESHOLD: 'climb_threshold',
  ENTER_CABIN: 'enter_cabin',
  TURN_AND_SETTLE: 'turn_and_settle',
  DOORS_CLOSING: 'doors_closing',
  DEPARTURE_PAUSE: 'departure_pause',
  DEPARTING: 'departing',
  COMPLETED: 'completed',
});
