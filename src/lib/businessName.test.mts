import assert from "node:assert/strict";
import { test } from "node:test";
import { nameProblem } from "./businessName";

const at = (website: string, more: { slug?: string; area?: string } = {}) => ({ website, ...more });

test("a place is not a name, a business with its state on is", () => {
  for (const name of ["Los Angeles, CA", "Pasadena, California", "California", "Belltown, Seattle, WA", "Arvada, CO"]) assert.equal(nameProblem(name, at("https://shop.example")), "place", name);
  assert.equal(nameProblem("Alhambra CA", at("https://shop.example", { area: "Alhambra, CA" })), "place");
  assert.equal(nameProblem("Alhambra", at("https://shop.example", { area: "Alhambra, CA" })), "place");
  for (const name of ["Andy's Pet Grooming, CA", "Hash House A Go Go", "Robert H. Cohen MD"]) assert.equal(nameProblem(name, at("https://shop.example")), null, name);
});

test("a page or site word, a builder's placeholder and an error page are not names", () => {
  for (const name of ["website", "Website", "Home", "Main", "Order Online", "About Us", "Locally Operated", "Department"]) assert.equal(nameProblem(name, at("https://pekingtavern.example")), "page word", name);
  for (const name of ["MySite", "My Site", "Wix.com", "null", "logos", "Picture", "Yelp", "Namecheap"]) assert.ok(nameProblem(name, at("https://pekingtavern.example")), name);
  for (const name of ["Just a moment...", "Page not found", "Error 404 - Not Found", "Access Denied", "Sorry, you have been blocked", "The Website is Currently Down"]) assert.equal(nameProblem(name, at("https://example.com")), "error page", name);
});

test("the website's address or the lead's own slug is not a name", () => {
  assert.equal(nameProblem("thecbdboutique.com", at("https://thecbdboutique.com")), "address");
  assert.equal(nameProblem("SECRETTATTOOART.COM", at("https://secrettattooart.com")), "address");
  assert.equal(nameProblem("styling-studio", at("https://stylingstudio.example", { slug: "styling-studio" })), "address");
});

test("a generic service is not a name unless the domain says it is", () => {
  assert.equal(nameProblem("Dog Grooming", at("https://purrrfectpawsgrooming.com")), "generic service");
  assert.equal(nameProblem("petgrooming", at("https://purrrfectpawsgrooming.com")), "generic service");
  assert.equal(nameProblem("Top-Rated HVAC Repair in Los Angeles", at("https://lahvaclc.com", { area: "Los Angeles, CA" })), "generic service");
  assert.equal(nameProblem("Pasadena HVAC Repair Expert", at("https://pasadenahvacrepairexpert.info", { area: "Pasadena, CA" })), null);
  for (const name of ["Simply Nail Bar", "Urban Gyro & Chicken"]) assert.equal(nameProblem(name, at("https://shop.example")), null, name);
});

test("a slogan is not a name", () => {
  for (const name of ["Protect. Enhance. Preserve.", "Open early, leave late!", "Where Neighbors Become Family"]) assert.equal(nameProblem(name, at("https://shop.example")), "slogan", name);
  for (const name of ["Kimchi Pop!", "Barton & Chase Inc.", "220 Salon", "303 Windows", "Secret Tattoo Art", "LC Heating & Air"]) {
    assert.equal(nameProblem(name, at("https://shop.example")), null, name);
  }
  assert.equal(nameProblem("Styling Studio", at("https://stylingstudio.com")), null);
});
