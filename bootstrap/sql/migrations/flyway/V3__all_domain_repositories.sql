-- Configuration, not sample data: one repository per remaining Phase 1 domain (ADR-0001), so requests and the
-- mastering job can name them. Master IDs: GR-<letter>-NNNNNN (repoio-stream/config/<domain>.yaml master_prefix).
INSERT INTO repository (id, name, domain, display_name, display_name_ar, id_prefix, status) VALUES
  ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e02', 'vendor-master',   'vendor',   'Vendor master',   'الموردون الرئيسي',  'GR-V', 'active'),
  ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e03', 'product-master',  'product',  'Product master',  'المنتجات الرئيسي',  'GR-P', 'active'),
  ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e04', 'author-master',   'author',   'Author master',   'المؤلفون الرئيسي',  'GR-A', 'active'),
  ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e05', 'employee-master', 'employee', 'Employee master', 'الموظفون الرئيسي',  'GR-E', 'active'),
  ('7d1c1a52-3f0e-4d6b-9a57-0b2c4f6a1e06', 'store-master',    'store',    'Store master',    'المنافذ الرئيسي',   'GR-S', 'active');
