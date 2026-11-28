CREATE TABLE catalog (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL COLLATE NOCASE UNIQUE,
  description TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  image_alt TEXT NOT NULL DEFAULT '',
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
  position INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
INSERT INTO catalog (id,name,description,image,image_alt,position) VALUES
('native','Nigerian native wear','Request custom agbada, Ankara outfits, and aso-ebi sets for weddings, celebrations, and groups.','https://images.pexels.com/photos/30879257/pexels-photo-30879257.jpeg?auto=compress&cs=tinysrgb&w=850','Nigerian man wearing traditional Yoruba attire',10),
('casual','T-shirts & polos','Branded basics for teams, events, and merchandise.','/apparel.jpg','Casual garments on hangers',20),
('workwear','Uniforms & workwear','Coordinated apparel for staff and organisations.','/workwear.jpg','Garments displayed for selection',30),
('custom','Custom apparel','Share a reference or a specification for your own garment.','/custom.jpg','Rows of garments on a clothing rack',40);
