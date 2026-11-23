import PDFNumberTree from '../number_tree';

const STYLES = {
  decimal: 'D',
  upperRoman: 'R',
  lowerRoman: 'r',
  upperAlpha: 'A',
  lowerAlpha: 'a',
};

export default {
  /**
   * Set how pages are labelled from `pageIndex` on, until the next range.
   *
   * @param {number} pageIndex - zero-based index of the first page of the range
   * @param {object} [options]
   * @param {'decimal' | 'upperRoman' | 'lowerRoman' | 'upperAlpha' | 'lowerAlpha'} [options.style] - numbering style, no number is shown without one
   * @param {string} [options.prefix] - text in front of the number
   * @param {number} [options.start] - the number of the first page of the range, defaults to 1
   * @returns {this}
   */
  addPageLabel(pageIndex, options = {}) {
  if (!this._pageLabels) {
    this._pageLabels = new PDFNumberTree();
    this._root.data.PageLabels = this._pageLabels;
  }

  const dict = {};

  if (options.style) {
    dict.S = STYLES[options.style];
  }
  if (options.prefix) {
    dict.P = String(options.prefix);
  }
  if (options.start !== undefined && options.start !== null) {
    dict.St = options.start;
  }

  this._pageLabels.add(pageIndex, dict);
  return this;
},
};
