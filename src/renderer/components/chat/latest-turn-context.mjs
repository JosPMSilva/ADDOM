import { createContext } from 'react'

// The id of the newest turn in the visible thread, so a turn can tell whether it is still the one
// a follow-up would continue.
export const LatestTurnIdContext = createContext('')

// Why a turn ADDOM started itself began (its wake action), by turn id; shown as the turn's first stream row.
export const TurnOpeningReasonContext = createContext(null)
