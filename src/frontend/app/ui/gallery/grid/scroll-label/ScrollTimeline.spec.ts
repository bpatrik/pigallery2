import {ScrollTimeline, TimelinePoint} from './ScrollTimeline';
import {GridLayout} from '../GridLayout';
import {MediaDTO} from '../../../../../../common/entities/MediaDTO';

describe('ScrollTimeline', () => {
  const month = (year: number, m: number): number => year * 12 + m;
  const monthName = (key: number): string => ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][key % 12];
  // evenly spread months of these years, newest first, with this many photos each
  const points = (fromYear: number, toYear: number, length: number, count = (): number => 10): TimelinePoint<number>[] => {
    const months: { key: number, count: number }[] = [];
    for (let y = toYear; y >= fromYear; --y) {
      for (let m = 11; m >= 0; --m) {
        months.push({key: month(y, m), count: count()});
      }
    }
    return months.map((p, i) => ({...p, y: i * length / months.length}));
  };
  const noAvoid = {y: -1000, px: 0};
  const labels = (ticks: { main: boolean, label: string }[], main: boolean): string[] => ticks.filter(t => t.main === main).map(t => t.label);

  describe('groups', () => {
    it('should count the media of a group from the line it starts on, skipping media without a key', () => {
      const media = (name: string): { media: MediaDTO } => ({media: {name} as MediaDTO});
      const layout = {
        lines: [
          {segments: [{media: [media('jun1'), media('jun2')]}]},
          {segments: [{media: [media('jun3'), media('none')]}, {media: [media('mar1')]}]},
          {segments: [{media: [media('mar2'), media('jun4')]}]}
        ]
      } as unknown as GridLayout;
      const monthOf = (m: MediaDTO): number | null => m.name === 'none' ? null : month(2021, m.name.startsWith('jun') ? 5 : 2);
      expect(ScrollTimeline.groups(layout, monthOf)).toEqual([
        {key: month(2021, 5), count: 3, line: 0},
        {key: month(2021, 2), count: 2, line: 1},
        // another order in the groups: a new one
        {key: month(2021, 5), count: 1, line: 2}
      ]);
    });
  });

  describe('dateTicks', () => {
    it('should show years with their months when there is room', () => {
      const ticks = ScrollTimeline.dateTicks(points(2024, 2025, 600), 600, noAvoid, monthName);
      expect(labels(ticks, true)).toEqual(['2025', '2024']);
      // the first month of a year is its main dot
      expect(ticks.filter(t => !t.main).length).toBe(22);
    });

    it('should label the months where the years leave room', () => {
      // a single year: its months tell where the page is
      const ticks = ScrollTimeline.dateTicks(points(2025, 2025, 600), 600, noAvoid, monthName);
      expect(labels(ticks, true)).toEqual(['2025']);
      expect(labels(ticks, false), 'December is the year').toEqual(['Nov', 'Oct', 'Sep', 'Aug', 'Jul', 'Jun', 'May', 'Apr', 'Mar', 'Feb', 'Jan']);
      // 25px apart: every second one
      expect(labels(ScrollTimeline.dateTicks(points(2024, 2025, 600), 600, noAvoid, monthName), false).filter(l => l).length).toBe(10);
    });

    it('should show decades with their years for a long time on a short rail', () => {
      const ticks = ScrollTimeline.dateTicks(points(1950, 2019, 300), 300, noAvoid, monthName);
      expect(labels(ticks, true)).toEqual(['2010', '2000', '1990', '1980', '1970', '1960', '1950']);
      expect(ticks.filter(t => !t.main).length, 'the years').toBe(70 - 7);
    });

    it('should have the dot of a round year where that year starts, not where its 5 years start', () => {
      // newest first: 2014 is the first of 2010-2014
      const p = points(2000, 2024, 300);
      const ticks = ScrollTimeline.dateTicks(p, 300, noAvoid, monthName);
      const mains = ticks.filter(t => t.main);
      expect(mains.map(t => t.label)).toEqual(['2020', '2015', '2010', '2005', '2000']);
      const start = (year: number): number => p.find(g => Math.floor(g.key / 12) === year)!.y;
      expect(mains.map(t => t.y)).toEqual([2020, 2015, 2010, 2005, 2000].map(start));
      // all labels of the rail are in order
      const years = ticks.filter(t => t.label).sort((a, b) => a.y - b.y).map(t => +t.label);
      expect(years).toEqual([...years].sort((a, b) => b - a));
    });

    it('should have the dot of a round year at the start also with the oldest first', () => {
      const p = points(2000, 2024, 300).reverse().map((g, i) => ({...g, y: i}));
      const mains = ScrollTimeline.dateTicks(p, 300, noAvoid, monthName).filter(t => t.main);
      expect(mains.map(t => [t.label, t.y])).toEqual([['2000', 0], ['2005', 60], ['2010', 120], ['2015', 180], ['2020', 240]]);
    });

    it('should label the oldest year there is if the round one has no photos', () => {
      const p = points(2000, 2024, 300).filter(g => Math.floor(g.key / 12) !== 2010);
      const mains = ScrollTimeline.dateTicks(p, 300, noAvoid, monthName).filter(t => t.main);
      expect(mains.map(t => t.label)).toEqual(['2020', '2015', '2011', '2005', '2000']);
    });

    it('should never show the same year twice', () => {
      for (const from of [1890, 1950, 1985, 2003, 2012, 2021]) {
        for (const length of [100, 300, 600, 1000]) {
          const newestFirst = points(from, 2024, length);
          const oldestFirst = [...newestFirst].reverse().map((p, i) => ({...p, y: newestFirst[i].y}));
          for (const p of [newestFirst, oldestFirst]) {
            // the labels of the months are names
            const years = ScrollTimeline.dateTicks(p, length, noAvoid, monthName).map(t => t.label).filter(l => /^\d+$/.test(l));
            expect(years.length).toBeGreaterThan(0);
            expect(new Set(years).size, from + ' on ' + length + 'px: ' + years).toBe(years.length);
          }
        }
      }
    });

    it('should leave out the small dots when they do not fit', () => {
      const ticks = ScrollTimeline.dateTicks(points(2016, 2025, 300), 300, noAvoid, monthName);
      expect(ticks.filter(t => t.main).length).toBe(10);
      expect(ticks.filter(t => !t.main), '120 months on 300px').toEqual([]);
    });

    it('should make the dots of more photos bigger', () => {
      let i = 0;
      // the newer year has 10 times more photos
      const ticks = ScrollTimeline.dateTicks(points(2024, 2025, 600, () => i++ < 12 ? 100 : 10), 600, noAvoid, monthName);
      const [newer, older] = ticks.filter(t => t.main);
      expect(newer.r).toBeGreaterThan(older.r);
    });

    it('should keep a dot without its label where the label has no room', () => {
      // most photos are in 2025: the other years are squeezed at the end
      const p: TimelinePoint<number>[] = [
        {key: month(2025, 0), count: 1000, y: 0},
        {key: month(2024, 0), count: 1, y: 290},
        {key: month(2023, 0), count: 1, y: 295},
        {key: month(2022, 0), count: 1, y: 300}
      ];
      expect(labels(ScrollTimeline.dateTicks(p, 300, noAvoid, monthName), true)).toEqual(['2025', '2024', '', '']);
    });

    it('should not label next to the handle', () => {
      const ticks = ScrollTimeline.dateTicks(points(2024, 2025, 600), 600, {y: 300, px: 26}, monthName);
      expect(labels(ticks, true)).toEqual(['2025', '']);
    });

    it('should have no timeline for a single month', () => {
      expect(ScrollTimeline.dateTicks([{key: month(2025, 0), count: 10, y: 0}], 300, noAvoid, monthName)).toEqual([]);
    });
  });

  describe('labelTicks', () => {
    it('should show a dot for every group of the order, labelled where there is room', () => {
      const p = ['A', 'A', 'B', 'C', 'D'].map((key, i) => ({key, count: 1, y: i * 10}));
      const ticks = ScrollTimeline.labelTicks(p, 600, noAvoid);
      expect(ticks.map(t => t.y)).toEqual([0, 20, 30, 40]);
      expect(ticks.map(t => t.label), '10px apart').toEqual(['A', 'B', '', 'D']);
      expect(ticks[0].r, 'A has 2 photos').toBeGreaterThan(ticks[1].r);
    });

    it('should leave out the dots that would be on the previous one', () => {
      const p = Array.from({length: 300}, (_, i) => ({key: 'folder ' + i, count: 1, y: i}));
      expect(ScrollTimeline.labelTicks(p, 300, noAvoid).length, '300 folders on 300px').toBe(75);
    });

    it('should have no timeline for a single group', () => {
      expect(ScrollTimeline.labelTicks([{key: 'A', count: 1, y: 0}, {key: 'A', count: 1, y: 10}], 300, noAvoid)).toEqual([]);
    });
  });
});
