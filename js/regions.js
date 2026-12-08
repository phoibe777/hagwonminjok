export async function loadRegions(client) {
  const { data, error } = await client.from('regions').select('id,province,district,legacy_key').order('id');
  if (error) throw error;
  return data;
}

export function bindRegions(province, district, regions, { search = false } = {}) {
  const provinces = [...new Set(regions.map(region => region.province))];
  province.replaceChildren(new Option(search ? '전체 시·도' : '시·도 선택', ''));
  for (const name of provinces) province.add(new Option(name, name));

  function updateDistricts() {
    district.replaceChildren(new Option(search ? '전체 시·군·구' : '시·군·구 선택', ''));
    for (const region of regions.filter(item => item.province === province.value)) {
      district.add(new Option(region.district, region.id));
    }
    district.disabled = !province.value;
  }

  province.addEventListener('change', updateDistricts);
  updateDistricts();
  return {
    set(id) {
      const region = regions.find(item => item.id === Number(id));
      province.value = region?.province ?? '';
      updateDistricts();
      district.value = region?.id ?? '';
    },
    ids() {
      if (district.value) {
        const selected = regions.find(item => item.id === Number(district.value));
        if (selected?.district.endsWith('시')) {
          return regions.filter(item => item.province === selected.province
            && (item.id === selected.id || item.district.startsWith(`${selected.district} `))).map(item => item.id);
        }
        return [Number(district.value)];
      }
      return regions.filter(item => item.province === province.value).map(item => item.id);
    }
  };
}
