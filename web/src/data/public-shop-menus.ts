// Public menu snapshots; amounts are cents. Keep each dish with its own source.
const buddakan = 'https://buddakannyc.com/';
const pastis = 'https://pastisnyc.com/';
const devozione = 'https://www.ladevozionenyc.com/menu/a-la-carte/';
export const publicShopMenus: Record<string, { name: string; price: number; source: string }[]> = {
  buddakan: [{ name: 'Edamame Dumplings', price: 1200, source: buddakan }],
  pastis: [{ name: 'Cheeseburger à l’Américaine', price: 3200, source: pastis }],
  'la-devozione': [
    { name: 'Insalata d’Autunno', price: 2600, source: devozione },
    { name: 'Polpette al Sugo', price: 2500, source: devozione },
    { name: 'Frittata Napoletana', price: 1800, source: devozione },
    { name: 'Lollipop di Macaroni', price: 1700, source: devozione },
    { name: 'Impepata di Cozze', price: 1900, source: devozione },
    { name: 'La Devozione', price: 3400, source: devozione },
    { name: 'Tagliatelle alla Bolognese', price: 4000, source: devozione },
    { name: 'Vermicelli Cacio e Pepe', price: 3200, source: devozione },
    { name: 'Candele Spezzate con Ragù Napoletano', price: 3500, source: devozione },
    { name: 'Mezzi Rigatoni alla Carbonara', price: 3500, source: devozione },
    { name: 'Ziti alla Genovese', price: 3500, source: devozione },
    { name: 'Fusillata Casareccia with Massimo Bottura’s Pesto', price: 3000, source: devozione },
    { name: 'Orecchiette con Salsiccia e Broccoli Rapa', price: 3900, source: devozione },
    { name: 'Orzo alla Milanese e Osso Buco', price: 4800, source: devozione },
    { name: 'Mezze Maniche al Ragù di Cinghiale e Crema di Zucca', price: 4500, source: devozione },
    { name: 'Pappardelle ai Funghi Porcini', price: 3700, source: devozione },
    { name: 'Linguettine al Cavolo Nero e Matcha', price: 3500, source: devozione },
    { name: 'Vermicelli al Burro Affumicato con Cannellini e Scarola', price: 3700, source: devozione },
    { name: 'Canneroni Rigati con Totani e Patate', price: 3900, source: devozione },
    { name: 'Paccheri all’Astice', price: 5500, source: devozione },
    { name: 'Genovesine Mezzanelli Lisce con Lenticchie Beluga Nere e Vongole', price: 4000, source: devozione },
    { name: 'Pastamisù', price: 1700, source: devozione },
    { name: 'Cannoli Siciliani', price: 1600, source: devozione },
    { name: 'Caprese al Cioccolato', price: 1700, source: devozione },
  ],
};
