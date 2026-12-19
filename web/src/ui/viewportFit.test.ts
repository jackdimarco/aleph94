import { describe, expect, it } from 'vitest';
import { computeFittedViewport } from './viewportFit';

describe('computeFittedViewport', () => {
  it('fills height and letterboxes width for a 4:3 menu on a 16:9 widescreen monitor', () => {
    expect(computeFittedViewport(1920, 1042, 640, 480)).toEqual({
      width: 1389,
      height: 1042,
    });
  });

  it('fills width and letterboxes height for a 16:10 game on a tall portrait viewport', () => {
    expect(computeFittedViewport(1004, 1260, 960, 600)).toEqual({
      width: 1004,
      height: 627,
    });
  });

  it('fills a 16:9 monitor cleanly for 960x600 gameplay', () => {
    expect(computeFittedViewport(1920, 1042, 960, 600)).toEqual({
      width: 1667,
      height: 1042,
    });
  });

  it('applies breathing padding in windowed mode while preserving aspect ratio', () => {
    expect(computeFittedViewport(1920, 1042, 960, 600, 57)).toEqual({
      width: 1484,
      height: 928,
    });
  });

  it('caps large displays at maxHeight while scaling down smoothly on smaller viewports', () => {
    expect(computeFittedViewport(2560, 1300, 1280, 720, 42, 1080)).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(computeFittedViewport(1024, 620, 1280, 720, 20, 1080)).toEqual({
      width: 984,
      height: 553,
    });
  });
});
