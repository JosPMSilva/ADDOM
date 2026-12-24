import { createContext, useContext } from 'react'

// Lets every image of one answer (inline or in the file strip) open the same gallery.
export const TurnImageGalleryContext = createContext(null)

export function useTurnImageGallery() {
  return useContext(TurnImageGalleryContext)
}
