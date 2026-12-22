local function customMesh(data)
    local service=game:GetService("AssetService")
    local edit=service:CreateEditableMesh()
    assert(edit,"NO_MEMORY")
    local vertices={}
    local function vertex(p)
        local vec=Vector3.new(p[1],p[2],p[3])
        if not vertices[vec] then vertices[vec]=edit:AddVertex(vec) end
        return vertices[vec]
    end
    for i=1,#data,3 do
        local a,b,c=data[i],data[i+1],data[i+2]
        local face=edit:AddTriangle(vertex(a),vertex(b),vertex(c))
        local uv={}
        for _,p in {a,b,c} do table.insert(uv,edit:AddUV(Vector2.new(p[4],p[5]))) end
        edit:SetFaceUVs(face,uv)
    end
    edit:RemoveUnused()
    return edit
end
