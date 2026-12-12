/**
 * Minimal DOM geometry shims for PDF.js in the Node test environment. PDF.js
 * only needs these for rendering; exporting text does not use canvas. They are
 * deliberately tiny and test-only.
 */

type MatrixLike = {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
};

function toValues(init?: number[] | string | MatrixLike): number[] {
  if (Array.isArray(init)) {
    return init.length === 6 ? init : [1, 0, 0, 1, 0, 0];
  }

  if (typeof init === "string") {
    const parsed = init
      .split(/[\s,]+/)
      .map(Number)
      .filter(Number.isFinite);
    return parsed.length === 6 ? parsed : [1, 0, 0, 1, 0, 0];
  }

  if (init) {
    return [init.a, init.b, init.c, init.d, init.e, init.f];
  }

  return [1, 0, 0, 1, 0, 0];
}

class DOMMatrixPolyfill {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;
  is2D = true;

  constructor(init?: number[] | string | MatrixLike) {
    const [a, b, c, d, e, f] = toValues(init);
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    this.e = e;
    this.f = f;
  }

  get isIdentity(): boolean {
    return (
      this.a === 1 && this.b === 0 && this.c === 0 && this.d === 1 && this.e === 0 && this.f === 0
    );
  }

  multiplySelf(other: MatrixLike): this {
    const { a, b, c, d, e, f } = this;
    this.a = a * other.a + c * other.b;
    this.b = b * other.a + d * other.b;
    this.c = a * other.c + c * other.d;
    this.d = b * other.c + d * other.d;
    this.e = a * other.e + c * other.f + e;
    this.f = b * other.e + d * other.f + f;
    return this;
  }

  preMultiplySelf(other: MatrixLike): this {
    const copy = new DOMMatrixPolyfill(other);
    copy.multiplySelf(this).copyInto(this);
    return this;
  }

  translateSelf(x = 0, y = 0): this {
    return this.multiplySelf({ a: 1, b: 0, c: 0, d: 1, e: x, f: y });
  }

  scaleSelf(x = 1, y = x): this {
    return this.multiplySelf({ a: x, b: 0, c: 0, d: y, e: 0, f: 0 });
  }

  rotateSelf(angle = 0): this {
    const radians = (angle * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return this.multiplySelf({ a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 });
  }

  invertSelf(): this {
    const determinant = this.a * this.d - this.b * this.c;

    if (determinant === 0) {
      this.a = this.b = this.c = this.d = this.e = this.f = 0;
      return this;
    }

    const { a, b, c, d, e, f } = this;
    this.a = d / determinant;
    this.b = -b / determinant;
    this.c = -c / determinant;
    this.d = a / determinant;
    this.e = (c * f - d * e) / determinant;
    this.f = (b * e - a * f) / determinant;
    return this;
  }

  multiply(other: MatrixLike): DOMMatrixPolyfill {
    return new DOMMatrixPolyfill(this).multiplySelf(other);
  }

  preMultiply(other: MatrixLike): DOMMatrixPolyfill {
    return new DOMMatrixPolyfill(this).preMultiplySelf(other);
  }

  translate(x = 0, y = 0): DOMMatrixPolyfill {
    return new DOMMatrixPolyfill(this).translateSelf(x, y);
  }

  scale(x = 1, y = x): DOMMatrixPolyfill {
    return new DOMMatrixPolyfill(this).scaleSelf(x, y);
  }

  rotate(angle = 0): DOMMatrixPolyfill {
    return new DOMMatrixPolyfill(this).rotateSelf(angle);
  }

  inverse(): DOMMatrixPolyfill {
    return new DOMMatrixPolyfill(this).invertSelf();
  }

  copyInto(target: MatrixLike): this {
    target.a = this.a;
    target.b = this.b;
    target.c = this.c;
    target.d = this.d;
    target.e = this.e;
    target.f = this.f;
    return this;
  }

  toString(): string {
    return `matrix(${[this.a, this.b, this.c, this.d, this.e, this.f].join(", ")})`;
  }
}

class ImageDataPolyfill {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
  }
}

class Path2DPolyfill {
  addPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  bezierCurveTo() {}
  quadraticCurveTo() {}
  rect() {}
  arc() {}
  arcTo() {}
  ellipse() {}
}

function defineGeometryGlobal(name: string, value: unknown): void {
  if (!(name in globalThis)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value,
      writable: true,
    });
  }
}

defineGeometryGlobal("DOMMatrix", DOMMatrixPolyfill);
defineGeometryGlobal("ImageData", ImageDataPolyfill);
defineGeometryGlobal("Path2D", Path2DPolyfill);
