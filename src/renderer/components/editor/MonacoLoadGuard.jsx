import React from 'react'

export function MonacoLoadError({ message }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-surface px-4 text-center">
      <p className="max-w-md text-xs text-danger-soft">
        {message}
      </p>
    </div>
  )
}
