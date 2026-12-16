'use strict';

// Prices are in pence.
const products = [
  { id: 1, name: 'Oak chopping board', price: 1850, image: 'board.svg', alt: 'Oak chopping board', text: 'Solid oak with a groove that catches the juice.', offer: true },
  { id: 2, name: 'Cast iron pan', price: 2400, image: 'pan.svg', alt: 'Cast iron pan', text: 'Goes from the hob to the oven.', offer: true },
  { id: 3, name: 'Linen apron', price: 2900, image: 'apron.svg', text: 'Two pockets and a long tie.', offer: false },
  { id: 4, name: 'Stoneware teapot', price: 3200, image: 'teapot.svg', alt: 'Stoneware teapot', text: 'Holds four cups.', offer: true },
  { id: 5, name: 'Set of six spoons', price: 900, image: 'spoons.svg', alt: 'Six wooden spoons', text: 'Beech wood, in six sizes.', offer: false },
  { id: 6, name: 'Stand mixer', price: 12900, image: 'mixer.svg', alt: 'Stand mixer', text: 'Five litre bowl and three speeds.', offer: true },
];

const ratings = { 1: 4.6, 2: 4.8, 4: 4.1, 6: 4.7 };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function stars(id) {
  await wait(900);
  return ratings[id];
}

module.exports = { products, stars };
