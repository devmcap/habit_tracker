import { createContext, useContext } from 'react'

/** Incremented whenever the backend comes back online; pages reload when it changes. */
export const ReloadSignal = createContext(0)

export const useReloadSignal = (): number => useContext(ReloadSignal)
