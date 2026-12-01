import { afterEach, describe, expect, it } from 'vitest'
import { adoptIndexCategories, shelfPlacementForCategories } from '../shelfGrouping'

afterEach(() => adoptIndexCategories([]))

describe('a category the parts index adds after this app was built', () => {
  const lidar = { id: 'distance-lidar', label: 'Lidar', order: 9, parent: 'distance' }

  it('is unknown until the index is loaded, then groups its parts under the right tab', () => {
    expect(shelfPlacementForCategories('inputs', ['distance-lidar'])).toBeNull()
    adoptIndexCategories([lidar])
    expect(shelfPlacementForCategories('inputs', ['distance-lidar'])?.group).toBe('Distance › Lidar')
    expect(shelfPlacementForCategories('power', ['distance-lidar'])).toBeNull()
  })

  it('never rewrites a category the app ships', () => {
    const before = shelfPlacementForCategories('inputs', ['distance-ultrasonic'])
    adoptIndexCategories([lidar, { id: 'distance-ultrasonic', label: 'Renamed', order: 1, parent: 'power' }])
    expect(shelfPlacementForCategories('inputs', ['distance-ultrasonic'])?.group).toBe(before?.group)
    expect(shelfPlacementForCategories('power', ['distance-ultrasonic'])).toBeNull()
  })
})
